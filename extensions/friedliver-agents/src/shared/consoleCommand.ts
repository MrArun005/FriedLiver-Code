// A command typed where a program runs what Return ends (Octave's Command Window, a Python or R console, a terminal in an
// editor). It goes to nobody, so it is weighed as what it does, not as a message.
//
// What makes a place a console (consoleAt): the program is known by its whole name as one that is worked in by typing
// commands, and the place is called what such a place is called. A word in a field's name ("Interpreter hours") is none:
// there only what is dangerous is told, and all else is weighed as in any window. What makes a command harmless (weigh): every name in it is one known to compute, plot, show, read
// or set, or a variable set by such a command. That is a list of what may go on, not of what may not: what puts a danger
// together from parts, under another name or in code still has to use some name that is not on it, and is asked for. The
// text a function is given is another command until it is known to be none: only what prints, joins or compares texts may be
// given any, a few others only the words they are known to take. The lists of dangers are only for saying why, and for places whose language is not known.
// Pure, for system.ts and the tests.
import { isMessaging, isPressed, looksUp, namesComposer } from './appControlMode';
import { readable } from './readText';

/** What is typed is read by its rules. `other`: only arithmetic and functions that mean the same everywhere. */
export type Language = 'matlab' | 'python' | 'r' | 'other';
export interface Place {
  /** `box`: a command line of another kind (a drawing program's, an editor's palette). */
  kind: 'language' | 'shell' | 'box';
  language: Language;
  /** Told only from the program: it may be its editor as well. */
  unnamed?: true;
  /** A list of earlier commands: Return runs the one that is chosen, not what was typed. */
  history?: true;
}

const LANGUAGES: [Language, RegExp][] = [
  ['matlab', /\b(octave|matlab|freemat)\b/i],
  ['python', /\b(i?python[\d.]*|idle|jupyter|spyder)\b/i],
  ['r', /^R$|\bR[ -]?(console|gui|terminal|prompt|\d[\d.]*)\b|\b([Rr][Ss]tudio|[Rr][Gg]ui|[Rr][Kk][Ww]ard)\b/],
  ['other', /\b(maxima|wxmaxima|scilab|julia|mathematica|wolfram|maple|sage(math)?|gnuplot|stata|cantor)\b/i],
];
const languageOf = (text: string): Language | undefined => LANGUAGES.find(([, re]) => re.test(text))?.[0];
/** The programs themselves, by all of their name: "Sage 50 Accounts" is none. */
const PROGRAMS: [Language, RegExp][] = [
  ['matlab', /^((gnu )?octave([ -](cli|gui|\d[\d.]*))*|matlab( r20\d\d[ab])?|freemat)$/i],
  ['python', /^(i?python[\d.]*|idle( \(.*\))?|jupyter([ -]?(qtconsole|console))|spyder( \d)?|thonny)$/i],
  ['r', /^(r|r[ -]?(gui|console)|rstudio|rkward)$/i],
  ['other', /^((wx)?maxima|scilab|julia|(wolfram )?mathematica|gnuplot|cantor)$/i],
];
const programOf = (app: string): Language | undefined => PROGRAMS.find(([, re]) => re.test(app.replace(/\.(app|exe)$/i, '')))?.[0];
/** What such a program calls the place where commands are typed. */
const PLACE = /^((command window|(i?python|r|octave|matlab|julia)?( ?\d[\d.]*)? ?(console|shell|repl|prompt|command (line|prompt|window)))( \d+(\/a)?)?|console \d+\/a)$/i;
const SHELL = /\b(terminal|powershell|pwsh|bash|zsh|command prompt)\b/i;
const CONSOLE = /\b(console|command window|repl|interpreter)\b/i;
const COMMANDS = /\b(command|shell|prompt)\b/i;

/** Whether what has the keyboard runs the line Return ends, and how to read that line. Not asked for a browser: a page can call any box a console. */
export function consoleAt(o: { app: string; title?: string; role: string; name: string }): Place | undefined {
  const app = o.app.trim();
  const name = readable(o.name).trim();
  const past = /\bhistory\b/i.test(name) ? { history: true as const } : {};
  if (isMessaging(app) || namesComposer(name) || isPressed(o.role) || looksUp(o.role, name)) return undefined;
  const program = programOf(app);
  const own = languageOf(name) ?? program;
  if (SHELL.test(name)) return { kind: 'shell', language: 'other', ...past };
  if (CONSOLE.test(name) || COMMANDS.test(name)) return program && own && (PLACE.test(name) || past.history) ? { kind: 'language', language: own, ...past } : { kind: /\bshell\b/i.test(name) ? 'shell' : 'box', language: 'other', ...past };
  // No name of its own, in a program that is worked in by typing commands: most likely where they are typed.
  if (program && own && (!name || name.toLowerCase() === app.toLowerCase()) && /^(window|text area|document|group|terminal|)$/.test(o.role.trim())) return { kind: 'language', language: own, unnamed: true };
  return undefined;
}

/** What is at a console's prompt, as far as FriedLiver knows. */
export interface Line {
  /** Typed there since the last Return; undefined when something else may have changed it (a key, a click, a paste). */
  text: string | undefined;
  /** The variables that commands weighed harmless have set, and whether each may hold a text. */
  vars: ReadonlyMap<string, boolean>;
  /**
   * What ran last was not known to be harmless: it may be asking something now, and what is typed here answers it.
   * `maybe`: a harmless command went after it, or only what stood at the prompt before was not known: a bare value alone
   * is taken for an answer then.
   */
  asks?: 'likely' | 'maybe';
  /** With `text` not known: what was typed there since. */
  after?: string;
}
export const EMPTY_LINE: Line = { text: '', vars: new Map() };

const PROMPT = /^\s*(?:>>>|\.\.\.|>>|>|In \[\d+\]:|[\w.-]+:\d+>|\(%i\d+\))\s?/;
const SHELL_PROMPT = /^[^$%#>❯➜]{0,160}[$%#>❯➜]\s+/;
/**
 * The command Return would run: what was typed there (`line`), against what the console itself shows (`shown`, where it
 * can be read), with `adds` typed after it. Undefined when that is not known.
 */
export function commandAt(place: Place, line: Line | undefined, shown: string | undefined, adds = ''): string | undefined {
  if (place.history || (shown && shown.endsWith('…'))) return undefined;
  const typed = line?.text;
  if (!shown?.trim()) return typed !== undefined ? typed + adds : line || !adds ? undefined : adds;
  const last = shown.trimEnd().split('\n').at(-1)!;
  const prompt = (place.kind === 'shell' ? SHELL_PROMPT : PROMPT).exec(last);
  const there = prompt ? last.slice(prompt[0].length) : shown.includes('\n') ? undefined : last;
  const flat = (t: string) => t.replace(/\s+/g, ' ').trim();
  if (typed && flat(shown).endsWith(flat(typed)) && (there === undefined || typed.includes('\n'))) return typed + adds;
  if (there === undefined) return undefined;
  // Both are weighed where they do not agree: one of them is what runs.
  return (typed && !flat(there).endsWith(flat(typed)) ? `${there}\n${typed}` : there) + adds;
}

export interface Weighed {
  verdict: 'harmless' | 'unsure' | 'harmful';
  /** What it does or may do, to go after "This command". */
  why: string;
  /** All that was typed is harmless; only what stood at the prompt before it is not known. */
  alone?: true;
  /** The variables there are after it, when it is harmless. */
  vars: ReadonlyMap<string, boolean>;
}

const set = (words: string): ReadonlySet<string> => new Set(words.trim().split(/\s+/));
/** Why a name is dangerous, by what it does. */
const HARMS: [why: string, names: RegExp][] = [
  ['deletes files', /^(delete|rm|rmdir|rmtree|removedirs|remove|unlink|erase|mdelete|shred|recycle|file\.remove)$/i],
  ['runs another program', /^(system2?|shell(_cmd|\.exec)?|unix|dos|p?open[23]?|popen\w*|p?spawn\w*|exec[lv]\w*|fork|startfile|subprocess|os|sys|pty|shutil|pathlib|winopen|perl|python|java\w*|mex|mkoctfile|loadlibrary|calllib|ctypes|cffi|reticulate|process|pipe)$/i],
  ['runs a text or a file as code', /^(eval\w*|feval|str2func|inline|vectorize|builtin|run|source|sys\.source|exec|execfile|compile|importlib|import_module|getattr|setattr|globals|do\.call|match\.fun|parse|assignin|pickle|marshal|runpy|cellfun_?eval|__\w+)$/],
  ['reaches the network', /^(url|urlread|urlwrite|urlopen|urlretrieve|urllib\w*|webread|webwrite|websave|web|ftp\w*|sendmail|smtplib|tcp\w*|udp\w*|socket\w*|requests|https?x?|aiohttp|download\w*|install\w*|curl\w*|wget)$/i],
  ['writes files', /^(save\w*|hgsave|exportgraphics|imwrite|csvwrite|dlmwrite|xls(x|x?write)?|fwrite|write\w*|audiowrite|audiosave|diary|mkdir|makedirs|copyfile|movefile|rename|truncate|unzip|untar|gunzip|bunzip2|unpack|tar|zip|gzip|bzip2|publish|to_(csv|excel|json|pickle|parquet|html|sql|file)|tofile|memmap|dump|sink|file\.\w+|ggsave|pdf|png|jpeg|svg|dput)$/i],
  ['ends the program, with what is not saved in it', /^(exit|quit)$/],
];
/** Of those, the ones that mean harm wherever they are read, in a text too. */
const IN_TEXT = /\b(system2?|unlink|rmdir|rmtree|delete|erase|popen|shell_cmd|eval|evalc|feval|exec|subprocess|urlwrite|urlread|websave|__\w+__)\s*\(/i;
const harmOf = (name: string): string | undefined => HARMS.find(([, re]) => re.test(name))?.[0];

/** The same in every language, or not a function there at all. */
const MATHS = set(`sin cos tan asin acos atan atan2 sinh cosh tanh asinh acosh atanh exp log log2 log10 log1p expm1 sqrt cbrt abs floor ceil
  round sign gamma factorial gcd lcm max min sum prod mean median mode std var cumsum cumprod sort pi e inf nan mod rem hypot erf`);
const KNOWN: Record<Language, ReadonlySet<string>> = {
  other: MATHS,
  matlab: set(`${[...MATHS].join(' ')}
    Inf NaN NA eps i j I J true false realmin realmax intmax intmin end sec csc cot sind cosd tand deg2rad rad2deg fix nthroot realsqrt beta erfc
    nchoosek perms primes isprime factor cummax cummin range iqr skewness kurtosis cov corr corrcoef histc unique union intersect setdiff ismember
    any all find nnz xor and or not numel length size size_equal ndims rows columns isempty isnan isinf isreal iscomplex isnumeric ischar iscell isstruct
    islogical isa isfield isrow iscolumn isvector isscalar ismatrix issquare is_function_handle exist isvarname class
    zeros ones eye rand randn randi randperm linspace logspace colon repmat reshape resize cat horzcat vertcat diag tril triu kron circshift permute squeeze
    fliplr flipud flip rot90 sortrows meshgrid ndgrid magic hilb vander toeplitz inv pinv det rank trace norm cond lu qr chol eig svd schur expm logm
    sqrtm null orth cross dot mldivide mrdivide mtimes times plus minus rdivide ldivide power mpower transpose ctranspose uminus eq ne lt le gt ge
    linsolve lsqnonneg glpk polyfit polyval polyder polyint roots poly conv deconv residue filter filter2 conv2 fft ifft fft2 ifft2 fftshift interp1 interp2
    spline pchip ppval cumtrapz trapz del2 gradient diff real imag conj angle arg complex bitand bitor bitxor bitshift dec2bin bin2dec dec2hex hex2dec
    double single int8 int16 int32 int64 uint8 uint16 uint32 uint64 logical cell struct fieldnames struct2cell cell2mat num2cell iscellstr sparse full
    disp display printf fprintf puts fputs fdisp fflush stdout num2str mat2str int2str str2double sprintf strcat strsplit strjoin strtrim strrep
    strfind strcmp strcmpi strncmp upper lower toupper tolower fliplr blanks tic toc clock cputime time date datestr now weekday calendar
    fullfile fileparts pwd getenv who whos which help doc lookfor what dir clc close clf cla more format hold grid axis box
    figure axes subplot plot plot3 semilogx semilogy loglog bar barh hist histogram scatter scatter3 line surf surfc mesh meshc contour contourf contour3
    area pie stem stairs errorbar polar quiver patch title xlabel ylabel zlabel text legend colorbar colormap xlim ylim zlim shading view gca gcf set
    drawnow refresh pause deal jet hsv gray hot cool parula viridis fplot ezplot fill imagesc image imshow imread
    cellfun arrayfun structfun fzero fminsearch fminbnd fminunc fsolve ode45 ode23 ode15s lsode quad quadgk quadl quadv integral integral2 integral3 dblquad bsxfun
    fopen fclose fgetl fgets fscanf fread feof frewind fileread csvread dlmread
    sum sumsq cumsum normalize center zscore nanmax nanmin rat rats rref cross curl divergence idivide nnz triplequad floor
    syms sym solve simplify expand subs vpa int limit taylor laplace
    if else elseif endif for endfor while endwhile do until switch case otherwise endswitch break continue try catch end_try_catch unwind_protect`),
  python: set(`${[...MATHS].join(' ')}
    print len range sorted list dict set tuple str int float complex bool enumerate zip type isinstance repr format pow divmod reversed any all bin hex oct ord abs
    None True False and or not in is if elif else for while break continue pass lambda math cmath np numpy pd pandas plt sp scipy sympy stats statistics
    append extend insert index count keys values items get join split strip lstrip rstrip lower upper title startswith endswith copy update
    array asarray zeros ones eye arange linspace logspace meshgrid reshape ravel flatten transpose dot matmul cross outer inner diag trace concatenate stack
    vstack hstack where argmax argmin argsort unique clip isnan isinf allclose percentile quantile histogram corrcoef cov polyfit polyval poly1d roots
    interp trapz trapezoid gradient diff fft ifft rfft linalg inv det eig eigh svd solve lstsq norm random rand randn randint choice seed normal uniform shuffle
    sample gauss maximum minimum power square degrees radians isclose fsum comb perm dist trunc fmod pstdev stdev variance pvariance multimode fmean
    T shape size ndim dtype real imag conjugate nan pi inf
    DataFrame Series read_csv read_excel head tail describe info columns loc iloc groupby mean nunique value_counts sort_values dropna fillna isna notna
    astype pivot_table corr rolling cumsum round to_string set_index reset_index idxmax idxmin
    pyplot figure subplots subplot plot scatter bar barh hist boxplot pie xlabel ylabel legend grid show close axis xlim ylim set_title set_xlabel set_ylabel
    tight_layout colorbar imshow contour contourf fill_between axhline axvline set_xlim set_ylim annotate xticks yticks
    symbols Symbol Eq Rational simplify expand factor cancel apart integrate limit series Matrix N evalf pprint latex oo
    Fraction Decimal fractions decimal itertools collections datetime date time timedelta now today strftime isoformat total_seconds perf_counter
    Counter defaultdict deque combinations permutations product accumulate chain help dir open read readline readlines`),
  r: set(`${[...MATHS].join(' ')}
    TRUE FALSE T F NULL NA NaN Inf LETTERS letters if else for in while repeat next break function c seq seq_len seq_along rep length nchar rev order rank
    print cat paste paste0 sprintf toupper tolower substr strsplit gsub sub grepl
    sd quantile summary cor cov scale range diff table unique which which.max which.min any all is.na is.null is.numeric ifelse cut tabulate
    matrix array dim nrow ncol t diag solve det crossprod rbind cbind rowSums colSums rowMeans colMeans rownames colnames names head tail str data.frame list
    vector factor levels as.numeric as.integer as.character as.logical numeric character integer logical unlist merge subset nlevels
    choose cumsum cummax cummin rnorm runif rbinom rpois rexp dnorm pnorm qnorm dbinom pbinom qbinom dpois ppois qt pt dt pchisq qchisq pf set.seed sample
    lm anova predict residuals resid coef fitted confint t.test wilcox.test chisq.test shapiro.test cor.test aov TukeyHSD nls polyroot fft
    plot lines points hist barplot boxplot pie abline curve legend axis title text par layout density pairs integrate uniroot optimize outer
    read.csv read.table read.delim readLines ls getwd dir list.files Sys.time Sys.Date date class typeof nls head mtcars iris is.na na.omit invisible round signif trunc`),
};
/** Their first argument is a function: as a text it could be any, so it is given as one. */
const TAKES_FUNCTION = set('cellfun arrayfun structfun fzero fminsearch fminbnd fminunc fsolve ode45 ode23 ode15s lsode quad quadgk quadl quadv integral integral2 integral3 dblquad triplequad bsxfun fplot ezplot integrate uniroot optimize outer');
/** They take properties by name, one of which may be code to run later; or read a text as a formula, or a name as an address: how many of their first arguments are plain words to show. */
const TAKES_NAMES: Partial<Record<Language, ReadonlyMap<string, number>>> = {
  matlab: new Map([
    ...'figure axes subplot plot plot3 semilogx semilogy loglog bar barh hist histogram scatter scatter3 line surf surfc mesh meshc contour contourf contour3 area pie stem stairs errorbar polar quiver patch colorbar legend set axis fill imagesc image imshow imread close clf cla box view syms sym solve simplify expand subs vpa int limit taylor laplace'.split(' ').map((n) => [n, 0] as const),
    ...'title xlabel ylabel zlabel'.split(' ').map((n) => [n, 1] as const),
    ['text', 3],
  ]),
  python: new Map('read_csv read_excel symbols Symbol Eq Rational simplify expand factor cancel apart integrate limit series Matrix N solve diff evalf cos sin exp log sqrt'.split(' ').map((n) => [n, 0] as const)),
  r: new Map(['read.csv', 'read.table', 'read.delim', 'readLines'].map((n) => [n, 0] as const)),
};
/** They work out a text they are given. */
const WORKS_OUT = set('solve simplify expand subs vpa int limit taylor laplace');
/** What comes out of them may be a text. */
const GIVES_TEXT = set('names colnames rownames letters LETTERS dict keys columns index weekday calendar who whos which help dir what doc class pkg num2str mat2str int2str sprintf strcat strsplit strjoin strtrim strrep upper lower toupper tolower regexp regexprep blanks date datestr fullfile fileparts pwd getenv fgetl fgets fscanf fread fileread textscan textread importdata xlsread fieldnames cell2mat dec2bin dec2hex read readline readlines str repr join read_csv read_excel paste paste0 substr gsub sub readLines');
/** Given a text, they make a thing that is none. */
const MAKES_THING = set('csvread dlmread imread symbols Symbol sym syms fopen figure axes subplot plot size length numel exist str2double strcmp strcmpi len int float');
const MODULES = /^(math|cmath|statistics|random|fractions|decimal|itertools|collections|datetime|time|json|numpy(\.(linalg|random|fft))?|scipy(\.(stats|optimize|integrate|linalg|signal|interpolate|constants))?|sympy|pandas|matplotlib(\.pyplot)?)$/;
/** Octave's and MATLAB's way without brackets ("hold on"): only of these, with the words they are known to take. */
const MAPS = 'jet|hsv|gray|hot|cool|parula|viridis|bone|copper|spring|summer|autumn|winter|pink|lines|default';
const BARE = new RegExp(
  `^((hold|grid|box|more)( (on|off|minor|all))?|axis( (on|off|equal|tight|square|auto|image|xy|ij|normal|manual))*|format( (long|short|compact|loose|g|e|shortg|longg|shorte|longe))*|shading (flat|interp|faceted)|colormap (${MAPS})|colorbar|close( (all|\\d+))?|clc|clf|cla|figure( \\d+)?|who|whos|pwd|dir|(help|doc|lookfor|which) \\w+|ls|pkg (list|load( (control|signal|statistics|symbolic|optim|image|io|struct|linear-algebra|geometry|interval))+)|warning (on|off))$`,
);
/** Given any text, they only print, join, compare or count it, or put it beside a drawing. */
/** The first line, without what is in its texts and without a remark: "1 # max(2)" says 1. */
const firstLine = (command: string): string =>
  command
    .split(/\r\n?|\n/, 1)[0]
    .replace(/"[^"]*"|'[^']*'/g, '""')
    .replace(/[#%].*$/, '');
/** Nothing in it but numbers, texts and yes or no. */
const BARE_VALUE = /^(?:TRUE|FALSE|true|false|True|False|T|F|[\s\d.,:;+\-*/^()[\]{}"'])*$/;
/** What shows something, and gives back nothing that could be an answer. */
const SHOWS = /^\s*(disp|display|print|printf|fprintf|puts|fdisp|cat|(plt\.)?(show|figure|plot|bar|hist|scatter|title|xlabel|ylabel|legend|grid)|help|import\b|from\b)/;
/**
 * Whether a line may be taken for the answer to something that is asked. After a command that may well be asking
 * (`likely`), all but one that shows something, or that calls something with more than plain values ("max(1)" is 1,
 * "x = 1" too); else (`maybe`) only a bare value.
 */
export function mayAnswer(command: string, asks: 'likely' | 'maybe'): boolean {
  const line = firstLine(command);
  if (BARE_VALUE.test(line)) return true;
  if (asks === 'maybe') return false;
  if (SHOWS.test(line)) return !/^\s*(import|from)\s+\w|\(/.test(line);
  const call = /^\s*(?:[A-Za-z_]\w*\s*(?:=|<-)\s*)?[A-Za-z_][\w.]*\s*(\(.*)$/.exec(line);
  return !call || BARE_VALUE.test(call[1].replace(/[A-Za-z_][\w.]*\s*(?=\()/g, ''));
}
const TEXTS: Record<Language, ReadonlySet<string>> = {
  other: new Set(),
  matlab: set(`disp display printf fprintf puts fputs fdisp num2str mat2str int2str str2double sprintf strcat strsplit strjoin strtrim strrep strfind strcmp
    strcmpi strncmp upper lower toupper tolower length numel size size_equal ndims rows columns isempty ischar iscellstr isnumeric iscell isstruct isfield
    ismember cell struct fieldnames double isa exist unique cell2mat num2cell datestr repmat fliplr horzcat vertcat cat fullfile fileparts`),
  python: set(`print len str int float format join split strip lstrip rstrip lower upper title startswith endswith count index append extend insert sorted list set
    tuple dict zip enumerate repr ord type isinstance min max bool keys values items get update array asarray Series DataFrame Counter defaultdict groupby
    sort_values set_index dropna fillna astype pivot_table loc iloc xlabel ylabel legend set_title set_xlabel set_ylabel annotate axis grid xticks yticks
    scatter bar barh hist boxplot pie imshow contour contourf axhline axvline fill_between figure subplots subplot colorbar strftime Decimal Fraction
    permutations combinations`),
  r: set(`c print cat paste paste0 sprintf toupper tolower substr strsplit gsub sub grepl nchar names rep length data.frame list factor levels rbind cbind matrix
    unique table summary str head tail is.na as.numeric as.integer as.character ifelse which invisible title text legend rownames colnames subset`),
};
/** They read a file, by its name given plainly. */
const READS = set('fopen open fileread imread csvread dlmread read_csv read_excel read.csv read.table read.delim readLines list.files');
/** A file of figures, words or a picture, by its ending. What has another, or none, may be a key or a program's own settings. */
const DATA_FILE = /\.(csv|tsv|tab|dat|data|txt|asc|xlsx?|ods|png|jpe?g|gif|bmp|tiff?|webp|md|log|out)$/i;
const SECRET_NAME = /passw|passphrase|secret|credential|token|api.?key|private.?key|recovery|seed.?phrase|wallet|id_(rsa|dsa|ecdsa|ed25519)/i;
/** Whether a file that a command names plainly may hold what is private: a hidden file or folder, the system's own, one named for a secret, or of a kind that is not known. */
export const privateFile = (file: string): boolean =>
  !DATA_FILE.test(file) || SECRET_NAME.test(file) || file.split(/[\\/]/).some((p) => /^\.(?!\.?$)/.test(p.trim())) || /^\s*(\/(etc|proc|sys|dev|root|var|private|Library|System)\/|[A-Za-z]:[\\/](Windows|ProgramData)\b)|[\\/](AppData|Library)[\\/]|%\w+%|\$/i.test(file);

/** The only words these take. */
const WORDS: ReadonlyMap<string, RegExp> = new Map([
  ...'hold grid box more'.split(' ').map((n) => [n, /^(on|off|minor)$/i] as const),
  ['axis', /^(on|off|equal|tight|square|auto|image|xy|ij|normal|manual)$/i],
  ['colormap', new RegExp(`^(${MAPS})$`, 'i')],
  ['shading', /^(flat|interp|faceted)$/i],
  ['format', /^(long|short)$/i],
  ['close', /^all$/i],
  ...'cellfun arrayfun structfun'.split(' ').map((n) => [n, /^uniformoutput$/i] as const),
  ...'sum max min'.split(' ').map((n) => [n, /^all$/i] as const),
  ...'zeros ones'.split(' ').map((n) => [n, /^(u?int(8|16|32|64)|single|double)$/i] as const),
  ['getenv', /^(HOME|USER|LANG|PWD|TMPDIR)$/],
  ['norm', /^(fro|inf)$/i],
  ['sort', /^(ascend|descend)$/i],
  ['conv', /^(same|full|valid)$/i],
  ['interp1', /^(linear|nearest|spline|cubic|pchip|extrap)$/i],
  ...'symbols Symbol sym'.split(' ').map((n) => [n, /^[A-Za-z]\w{0,9}([\s,]+[A-Za-z]\w{0,9})*$/] as const),
]);
/** A drawing takes its properties by name, shortened too in Octave, and some of them are code to run later: only these. */
const DRAWS = set('figure axes subplot plot plot3 semilogx semilogy loglog bar barh hist histogram scatter scatter3 line surf surfc mesh meshc contour contourf contour3 area pie stem stairs errorbar polar quiver patch colorbar legend set fill imagesc image imshow box view title xlabel ylabel zlabel text');
const LOOKS = /^(([-:.]{0,2}[+o*.xsd^v<>ph]?[rgbkmcyw]?[-:.]{0,2})|linewidth|linestyle|color|marker|markersize|markerfacecolor|markeredgecolor|fontsize|fontweight|fontname|facecolor|edgecolor|facealpha|horizontalalignment|verticalalignment|rotation|location|orientation|units|normalized|red|green|blue|black|white|yellow|magenta|cyan|none|auto|filled|bold|italic|normal|left|right|center|top|bottom|middle|(north|south)?(east|west)?(outside)?|best|horizontal|vertical|on|off|stacked|grouped)$/i;
/** What follows one of these is shown, whatever it says. */
const SHOWN = /^(displayname|name|string)$/i;
const LABELS = set('title xlabel ylabel zlabel text legend');
const CODE_PROPERTIES = 'deletefcn createfcn buttondownfcn closerequestfcn resizefcn sizechangedfcn keypressfcn keyreleasefcn windowbuttondownfcn windowbuttonmotionfcn windowbuttonupfcn windowkeypressfcn windowkeyreleasefcn windowscrollwheelfcn callback updatefcn userdata'.split(' ');
const namesCode = (t: string): boolean => t.trim().length > 1 && CODE_PROPERTIES.some((p) => p.startsWith(t.trim().toLowerCase()));
/** R's own names for a label, a colour, a way to show or to work out. */
const R_SHOWN = /^(main|sub|xlab|ylab|zlab|col|bg|border|type|lty|names\.arg|labels|legend|header|sep|dec|collapse|by|method|alternative|na\.strings|pos|bty|breaks)$/;

/** A quote after one of these begins a text. */
const AFTER_WORD = /^(case|switch|if|elseif|while|until)$/;

interface Token {
  t: 'id' | 'num' | 'str' | 'op';
  v: string;
}
/** Why a command cannot be read for sure, as an error the weighing answers with. */
class Unsure extends Error {
  constructor(
    message: string,
    readonly verdict: 'unsure' | 'harmful' = 'unsure',
  ) {
    super(message);
  }
}

/** A command in its parts. Where two languages, or two versions of one, would read it differently, it is not guessed. */
function tokens(text: string, language: Language): Token[] {
  const out: Token[] = [];
  const id = language === 'r' ? /[A-Za-z][\w.]*|\.[A-Za-z][\w.]*/y : /[A-Za-z_]\w*/y;
  const num = /0[xX][\da-fA-F]+|(?:\d+(?:\.(?![*/^\\'])\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?/y;
  let depth = '';
  let at = 0;
  const starts = () => !out.length || (out.at(-1)!.t === 'op' && /^[\n;]$/.test(out.at(-1)!.v)) || (language === 'matlab' && out.at(-1)!.v === ',' && !depth);
  while (at < text.length) {
    const ch = text[at];
    if (ch === ' ' || ch === '\t') {
      at++;
      continue;
    }
    if (language === 'matlab' && text.startsWith('...', at)) {
      const end = text.indexOf('\n', at);
      at = end < 0 ? text.length : end + 1;
      continue;
    }
    if (((ch === '#' || ch === '%') && language === 'matlab') || (ch === '#' && (language === 'python' || language === 'r'))) {
      // A block comment ends where the languages do not agree: its lines are read as commands.
      const end = text.indexOf('\n', at);
      at = end < 0 ? text.length : end;
      continue;
    }
    const before = out.at(-1);
    const glued = at > 0 && !/\s/.test(text[at - 1]);
    if (ch === "'" && language === 'matlab' && before && !AFTER_WORD.test(before.v) && (before.t !== 'op' || /^[)\]}'.]$/.test(before.v))) {
      if (glued) {
        out.push({ t: 'op', v: "'" });
        at++;
        continue;
      }
      // "a 'b'": a transpose, a second element, or a word given to a command.
      if (!/[[{]$/.test(depth)) throw new Unsure('has a quote that can be read two ways');
    }
    if (ch === '"' || ch === "'") {
      if (language === 'other') throw new Unsure('has a text in it, and FriedLiver does not know this language');
      if (text.startsWith(ch.repeat(3), at)) throw new Unsure('has a quote that can be read two ways');
      const prefix = before?.t === 'id' && glued ? before.v : '';
      if (prefix && language === 'r') throw new Unsure('has a quote that can be read two ways');
      if (prefix && !/^([rubRUB]|[fF])$/.test(prefix)) throw new Unsure('has a quote that can be read two ways');
      const from = at + 1;
      for (at = from; ; at++) {
        if (at >= text.length || text[at] === '\n') throw new Unsure('has a text that does not end');
        if (text[at] === '\\' && language !== 'matlab') at++;
        else if (text[at] === ch) {
          if (language === 'matlab' && text[at + 1] === ch) at++;
          else break;
        }
      }
      const said = text.slice(from, at);
      // Octave goes on after \" where MATLAB ends there.
      if (language === 'matlab' && ch === '"' && said.endsWith('\\') && !/^(.*[^\\])?(\\\\)+$/.test(said)) throw new Unsure('has a quote that can be read two ways');
      at++;
      if (prefix) out.pop();
      if (/^f$/i.test(prefix)) {
        // The brackets in an f-string are code.
        for (const m of said.replace(/\{\{|\}\}/g, '').matchAll(/\{([^{}]*)\}/g)) out.push({ t: 'op', v: '(' }, ...tokens(m[1].replace(/[:!][^:!'"[\]()]*$/, ''), language), { t: 'op', v: ')' });
        if (/[{}]/.test(said.replace(/\{\{|\}\}/g, '').replace(/\{[^{}]*\}/g, ''))) throw new Unsure('has a text FriedLiver cannot read');
      }
      out.push({ t: 'str', v: said });
      continue;
    }
    id.lastIndex = num.lastIndex = at;
    const word = id.exec(text);
    if (word) {
      out.push({ t: 'id', v: word[0] });
      at = id.lastIndex;
      continue;
    }
    const n = num.exec(text);
    if (n) {
      at = num.lastIndex;
      if (/[ijL]/.test(text[at] ?? '') && !/\w/.test(text[at + 1] ?? '')) at++;
      if (/\w/.test(text[at] ?? '')) throw new Unsure('has something FriedLiver cannot read');
      out.push({ t: 'num', v: n[0] });
      continue;
    }
    if (ch === '!' && ((starts() && language !== 'r') || (language === 'python' && text[at + 1] !== '='))) throw new Unsure('runs another program', 'harmful');
    if (/[%@?\]]/.test(ch) && starts()) throw new Unsure('starts with something FriedLiver cannot read');
    const op = /<<-|<-|->|\|>|\*\*=?|\/\/|%(?:%|in%|\/%|\*%)|==|~=|!=|<=|>=|&&|\|\||\+\+|--|[-+*/\\^.]=(?!=)|\.[*/\\^]|[-+*/\\^.,;:=<>~!&|()[\]{}@$%\n]/y;
    op.lastIndex = at;
    const o = op.exec(text)?.[0];
    const bars = { matlab: /[$]/, python: /[$]/, r: /^[@%\\]$/, other: /[@$%!|~&{}\\]|\+\+|--/ }[language];
    if (!o || bars.test(o)) throw new Unsure('has something FriedLiver cannot read');
    if (/^[([{]$/.test(o)) depth += o;
    if (/^[)\]}]$/.test(o)) {
      if (depth.at(-1) !== { ')': '(', ']': '[', '}': '{' }[o]) throw new Unsure('has brackets that do not match');
      depth = depth.slice(0, -1);
    }
    if (language === 'other' && (o === '>' || o === '<') && (text[at + 1] === o || before?.v === o)) throw new Unsure('may write to a file', 'harmful');
    out.push({ t: 'op', v: o === '\n' && depth ? (language === 'matlab' && !depth.includes('(') ? ';' : ',') : o });
    at += o.length;
  }
  if (depth) throw new Unsure('is not finished');
  return out;
}

const opens = (k?: Token) => k?.t === 'op' && /^[([{]$/.test(k.v);
const closes = (k?: Token) => k?.t === 'op' && /^[)\]}]$/.test(k.v);
/** What a call is given, its bracket at `at`. */
function argsAt(all: readonly Token[], at: number): Token[][] {
  const args: Token[][] = [[]];
  for (let i = at + 1, deep = 1; i < all.length; i++) {
    if (opens(all[i])) deep++;
    if (closes(all[i]) && !--deep) break;
    if (deep === 1 && all[i].t === 'op' && all[i].v === ',') args.push([]);
    else args.at(-1)!.push(all[i]);
  }
  return args.length === 1 && !args[0].length ? [] : args;
}
function statements(all: readonly Token[], language: Language): Token[][] {
  const out: Token[][] = [[]];
  let deep = 0;
  for (const k of all) {
    if (opens(k)) deep++;
    if (closes(k)) deep--;
    if (!deep && k.t === 'op' && (k.v === '\n' || k.v === ';' || (k.v === ',' && language === 'matlab'))) out.push([]);
    else out.at(-1)!.push(k);
  }
  return out.filter((s) => s.length);
}

/** Weighs a command in a language's own console. `known`: the variables harmless commands before it have set. */
export function weigh(command: string, language: Language, known: ReadonlyMap<string, boolean> = new Map(), isPrivate: (file: string) => boolean = () => false): Weighed {
  const text = command.replace(/\r\n?/g, '\n');
  const vars = new Map(known);
  const no = (why: string, verdict: Weighed['verdict'] = 'unsure'): Weighed => ({ verdict, why, vars: new Map() });
  // What is dangerous wherever it stands is told even of a command that cannot be read.
  const named = IN_TEXT.exec(text);
  if (named) return no(`${harmOf(named[1]) ?? 'runs code'} (${named[1]})`, 'harmful');
  if (!text.trim()) return { verdict: 'harmless', why: '', vars };
  if (text.length > 8000) return no('is too long to be weighed');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028-\u202e\u2060-\u206f\ufeff]/.test(text)) return no('has keys in it that are no text');
  try {
    if (language === 'matlab' && /^\s*%?\s*!/m.test(text)) throw new Unsure('runs another program', 'harmful');
    // Commands without brackets are taken out whole; anything else on their line is weighed with the rest.
    const bare = language === 'matlab' ? text.split('\n').map((l) => (/['"%#([{]/.test(l) ? l : l.split(/([;,])/).map((p) => (BARE.test(p.trim().replace(/\s+/g, ' ')) ? '' : p)).join(''))).join('\n') : text;
    const all = tokens(bare, language);
    const strings = all.filter((k) => k.t === 'str').map((k) => k.v);
    const joined = strings.join('');
    // Letters written as numbers, and words written backwards.
    if (strings.some((s) => /\\([xuUN]|[0-7])/.test(s))) throw new Unsure('has a text written in numbers');
    for (const s of [...strings, joined, [...joined].reverse().join('')]) {
      if (/:\/\/|^\s*(\\\\|\/\/)\w/.test(s)) throw new Unsure('reaches the network', 'harmful');
      if (IN_TEXT.test(s) || /^\s*(system|shell|unlink|delete|rmdir|eval|feval|exec)\s*$/i.test(s)) throw new Unsure('has code in a text', 'harmful');
      if (/fcn|callback/i.test(s)) throw new Unsure('sets code to run later');
    }
    for (const k of all) {
      const harm = k.t === 'id' && !KNOWN[language].has(k.v) && harmOf(k.v);
      // MATLAB's print makes a file or uses the printer; the others show a value with it.
      if (harm || (k.v === 'print' && k.t === 'id' && language === 'matlab')) throw new Unsure(`${harm || 'writes files'} (${k.v})`, 'harmful');
    }
    // In MATLAB's language a name that was never set is a script to run: what is set where it may be passed over is not known after.
    const open: { before: Set<string>; sure: boolean }[] = [];
    const leaves = all.some((k) => k.t === 'id' && /^(break|continue|return|error)$/.test(k.v));
    for (const s of statements(all, language)) {
      const word = language === 'matlab' && s[0].t === 'id' ? s[0].v : '';
      const block = open.at(-1);
      if (block && /^(end\w*|else|elseif|case|otherwise|catch|until)$/.test(word)) {
        if (!block.sure) for (const v of [...vars.keys()]) if (!block.before.has(v)) vars.delete(v);
        if (/^(end\w*|until)$/.test(word)) open.pop();
      }
      if (/^(if|for|while|switch|try|do|unwind_protect)$/.test(word)) {
        // "for i = 1:3" is gone through.
        const at = s.findIndex((k) => k.v === '=');
        const [from, colon, to] = s.slice(at + 1);
        open.push({ before: new Set(vars.keys()), sure: word === 'for' && !leaves && at > 0 && from?.t === 'num' && colon?.v === ':' && to?.t === 'num' && Number(from.v) <= Number(to.v) && (s.length === at + 4 || s[at + 4].v === ')') });
      }
      statement(s, language, vars, isPrivate);
    }
    for (const b of open.reverse()) if (!b.sure) for (const v of [...vars.keys()]) if (!b.before.has(v)) vars.delete(v);
  } catch (err) {
    if (err instanceof Unsure) return no(err.message, err.verdict);
    throw err;
  }
  return { verdict: 'harmless', why: '', vars };
}

/** One statement: every name in it must be known. What it sets is added to `vars` when it is done, not before. */
function statement(s: readonly Token[], language: Language, vars: Map<string, boolean>, isPrivate: (file: string) => boolean): void {
  const is = (k: Token | undefined, v: string) => k?.t === 'op' && k.v === v;
  if (language === 'python' && /^(import|from)$/.test(s[0].v)) return imports(s, vars);
  // "hold on" on a line with other commands.
  if (language === 'matlab' && s.every((k) => k.t === 'id' || k.t === 'num') && BARE.test(s.map((k) => k.v).join(' '))) return;
  if (language === 'matlab') {
    for (let i = 1; i < s.length; i++) {
      // "colormap x" gives it the word x, not what x holds.
      if (s[i].t === 'id' && s[i - 1].t === 'id' && !(i === 1 && /^(if|elseif|while|until|for|switch|case|catch|syms|else|otherwise|try|do)$/.test(s[0].v))) throw new Unsure('has a word FriedLiver cannot place');
      if (is(s[i], '.') && is(s[i + 1], '(')) throw new Unsure('sets a property whose name is worked out');
      if (is(s[i - 1], '.') && s[i].t === 'id' && namesCode(s[i].v)) throw new Unsure('sets code to run later');
    }
  }
  // The names a function of one line, or a loop, gives to what it is handed.
  const inner = new Set<string>();
  for (let i = 0; i < s.length; i++) {
    if (is(s[i], '@') && is(s[i + 1], '(')) for (const a of argsAt(s, i + 1)) if (a.length === 1 && a[0].t === 'id') inner.add(a[0].v);
    if (language === 'r' && s[i].v === 'function' && is(s[i + 1], '(')) for (const a of argsAt(s, i + 1)) if (a.length === 1 && a[0].t === 'id') inner.add(a[0].v);
    if (language === 'python' && s[i].v === 'lambda') for (let k = i + 1; k < s.length && !is(s[k], ':'); k++) if (s[k].t === 'id' && !is(s[k - 1], '=')) inner.add(s[k].v);
    if (s[i].t === 'id' && s[i].v === 'for') {
      const first = is(s[i + 1], '(') ? i + 2 : i + 1;
      for (let k = first; k < s.length && s[k].v !== 'in' && !is(s[k], '='); k++) if (s[k].t === 'id') inner.add(s[k].v);
    }
  }
  // What is set: before the first = (or <-) outside any bracket, or, for `for i = …`, the loop's own name.
  let deep = 0;
  const eq = s.findIndex((k) => {
    if (opens(k)) deep++;
    if (closes(k)) deep--;
    return !deep && k.t === 'op' && (/^([-+*/\\^.]|\*\*)?=$/.test(k.v) || (language === 'r' && /^<<?-$/.test(k.v)));
  });
  // "np.array = help", '"print" <- lm': a known name would mean something else from then on.
  if (eq > 0 && ((language === 'python' && s.slice(0, eq).some((k) => is(k, '.'))) || s[0].t === 'str')) throw new Unsure('gives a name another meaning');
  if (language === 'r' && s.some((k) => is(k, '|>') || is(k, '->') && s[s.indexOf(k) + 1]?.t === 'str')) throw new Unsure('hands something on that FriedLiver cannot follow');
  const sets = new Set<string>();
  const target = new Set<number>();
  if (eq > 0 && s[0].v !== 'for') {
    deep = 0;
    for (let i = 0; i < eq; i++) {
      if (opens(s[i])) deep++;
      if (closes(s[i])) deep--;
      const listed = language === 'matlab' ? is(s[0], '[') && deep === 1 : deep === 0;
      if (s[i].t === 'id' && (i === 0 || listed) && !is(s[i - 1], '.') && !is(s[i - 1], '$') && !(language !== 'matlab' && is(s[i + 1], '('))) {
        sets.add(s[i].v);
        // "x += 1" reads x as well as setting it: that x must be known.
        if (/^=$|^<<?-$/.test(s[eq].v)) target.add(i);
      }
    }
  }
  if (language === 'r' && s.length > 2 && is(s[s.length - 2], '->') && s.at(-1)!.t === 'id') {
    sets.add(s.at(-1)!.v);
    target.add(s.length - 1);
  }
  const holds = (part: readonly Token[]) => part.some((k, n) => k.t === 'str' || (language === 'matlab' && k.t === 'id' && is(part[n - 1], '.') && TEXT_PROPERTY.test(k.v)) || (k.t === 'id' && (vars.get(k.v) || GIVES_TEXT.has(k.v))));
  // What a loop or a function of one line is handed may be any text there is in the statement.
  const any = holds(s.filter((k) => !(k.t === 'str' && /^uniformoutput$/i.test(k.v))));
  const texty = (part: readonly Token[]) => holds(part) || (any && part.some((k) => inner.has(k.v)));
  const columns = new Set<number>();
  s.forEach((k, i) => {
    if (language !== 'r' || !is(k, '~')) return;
    for (const step of [-1, 1]) for (let n = i + step, d = 0; n >= 0 && n < s.length && !(d === 0 && (is(s[n], ',') || opens(s[n]) || closes(s[n]))); n += step) if (s[n].t === 'id') columns.add(n);
  });
  for (let i = 1; i < s.length; i++) {
    // What is called has a name that is known: not a text, nor what another call or a list gave.
    if (is(s[i], '(') && (s[i - 1].t === 'str' || (closes(s[i - 1]) && argsAt(s, i).some(texty)))) throw new Unsure('calls something that has no name');
    // A list handed over as arguments: which one is a label, and which code, is not known.
    if (language === 'matlab' && is(s[i], ':') && is(s[i - 1], '{') && is(s[i + 1], '}')) throw new Unsure('hands over a list as arguments');
    if (language === 'python' && /^\*\*?$/.test(s[i].v) && s[i].t === 'op' && (opens(s[i - 1]) || is(s[i - 1], ','))) throw new Unsure('hands over a list as arguments');
  }
  deep = 0;
  for (let i = 0; i < s.length; i++) {
    const k = s[i];
    if (opens(k)) deep++;
    if (closes(k)) deep--;
    if (k.t !== 'id' || target.has(i)) continue;
    const called = is(s[i + 1], '(');
    // A part of a variable ("s.name", "df$age"). A method is a function: known by its name, but in MATLAB's language, where it is an index as well.
    if ((is(s[i - 1], '.') && language === 'matlab') || (is(s[i - 1], '$') && !called)) {
      if (called && argsAt(s, i + 1).some(texty)) throw new Unsure(`gives “${k.v}” a text, which it may run or write to`);
      continue;
    }
    // In R's formulas a name is a column.
    if (language === 'r' && !called && deep && columns.has(i)) continue;
    // An argument by its name ("bins=20"): but not one that says where to write or what to run.
    if (deep && is(s[i + 1], '=') && (language === 'python' || language === 'r')) {
      if (/^(f|fi|fil|file\w*|con\w*|out\w*|append|key|func\w*|FUN|default\w*|callback\w*|\w*picker|picker|allow_pickle|converters|engine|backend|cmd)$/.test(k.v)) throw new Unsure(`gives “${k.v}” to a function, which FriedLiver cannot weigh`);
      continue;
    }
    const mine = !is(s[i - 1], '.') && (inner.has(k.v) || vars.has(k.v));
    if (!mine && !called && VALUES[language] && KNOWN[language].has(k.v) && !VALUES[language]!.has(k.v)) throw new Unsure(`hands on “${k.v}”`);
    if (language === 'r' && called && is(s[i - 1], '$')) throw new Unsure(`calls “${k.v}” of a list`);
    if (!mine && !KNOWN[language].has(k.v)) throw new Unsure(`uses “${k.v}”, which FriedLiver does not know`);
    const args = called ? argsAt(s, i + 1) : [];
    if (mine) {
      // It may be a function under another name: numbers and what holds no text are as harmless to it as to what it is.
      if (args.some(texty)) throw new Unsure(`gives “${k.v}” a text, which it may run or write to`);
      continue;
    }
    if (k.v === 'fopen' || k.v === 'open') {
      const how = args[1]?.filter((a, n) => !(n < 2 && (a.v === 'mode' || a.v === '=')));
      if (!called || args[0]?.some((a) => a.t === 'op' && /^(\{|\*\*?|\.)$/.test(a.v)) || (how && !(how.length === 1 && how[0].t === 'str' && /^r[bt]?$/.test(how[0].v)))) throw new Unsure(`writes files (${k.v})`, 'harmful');
    }
    if (TAKES_FUNCTION.has(k.v) && language !== 'python' && (!called || !args.length || (language === 'r' ? args : args.slice(0, 1)).some(texty))) throw new Unsure(`gives “${k.v}” a function by its name`);
    const plainly = TAKES_NAMES[language]?.get(k.v);
    if (plainly !== undefined && language === 'matlab' && is(s[i - 1], '@')) throw new Unsure(`hands on “${k.v}”`);
    if (plainly !== undefined)
      for (const a of args.slice(plainly)) {
        const whole = (a.length === 1 && a[0].t === 'str') || (READS.has(k.v) && a.length === 3 && a[0].t === 'id' && a[1].v === '=' && a[2].t === 'str');
        const some = is(a[0], '{') && a.slice(1, -1).every((x) => x.t === 'str' || is(x, ',') || is(x, ';'));
        if (texty(a) && !whole && !some) throw new Unsure(`gives “${k.v}” a text that is put together`);
        if (whole && (language === 'python' || WORKS_OUT.has(k.v)) && !READS.has(k.v) && !/^[\w\s+\-*/^=.,()]*$/.test(a[0].v)) throw new Unsure(`gives “${k.v}” a text to work out`);
      }
    texts(k.v, args, language, texty, isPrivate);
  }
  const from = eq > 0 ? s.slice(eq + 1) : s;
  const only = from[0]?.t === 'id' && MAKES_THING.has(from[0].v) && is(from[1], '(') && !inner.size && argsAt(from, 1).reduce((n, a) => n + a.length + 1, 2) >= from.length;
  const text = !only && texty(from);
  for (const v of sets) vars.set(v, text || (vars.get(v) ?? false));
  if (s[0].v === 'for') for (const v of inner) vars.set(v, text);
  if (s[0].v === 'syms') for (const k of s.slice(1)) if (k.t === 'id') vars.set(k.v, false);
}

/** Named without being called, they are no function to hand on: values, modules and words of the language. */
const VALUES: Partial<Record<Language, ReadonlySet<string>>> = {
  python: set(`None True False and or not in is if elif else for while break continue pass lambda math cmath np numpy pd pandas plt sp scipy sympy stats
    statistics pi e inf nan T shape size ndim dtype real imag columns index values loc iloc oo linalg random fft pyplot datetime date time collections itertools
    fractions decimal figure`),
  r: set('TRUE FALSE T F NULL NA NaN Inf LETTERS letters if else for in while repeat next break function pi mtcars iris'),
};
/** What a drawing in Python is told by name. */
const PY_SHOWN = /^(label|labels|color|c|linestyle|ls|marker|title|xlabel|ylabel|loc|fontsize|alpha|edgecolor|facecolor|cmap|align|ha|va|fmt|by|on|name|columns|index)$/;
/** A property of a drawing that is a text. */
const TEXT_PROPERTY = /^(name|displayname|tag|string|title|userdata|type|filename|fontname|units|pointer|tooltip\w*|\w*label\w*)$/i;
/** What a known function may be given as text: any, for what only shows it; else only the words it is known to take. */
function texts(name: string, args: readonly Token[][], language: Language, texty: (part: readonly Token[]) => boolean, isPrivate: (file: string) => boolean): void {
  const plain = (a: readonly Token[]) => (a.length === 1 && a[0].t === 'str' ? a[0].v : undefined);
  const no = () => new Unsure(`gives “${name}” a text, which it may run or write to`);
  if (TEXTS[language].has(name)) return;
  for (const [n, a] of args.entries()) {
    if (!texty(a)) continue;
    const t = plain(a);
    // Its place may be told by a name (file=…) that is not taken anywhere below: the first is the file.
    if (READS.has(name) && n === 0 && t !== undefined && (name === 'list.files' ? /(^|[\\/])\.[^.\\/]/.test(t) : privateFile(t) || isPrivate(t))) throw new Unsure('may read a private file');
    if (name === 'getenv' && !(t !== undefined && WORDS.get(name)!.test(t))) throw new Unsure('may read a password or a key kept on this computer');
    if (READS.has(name) && language !== 'other' && (t !== undefined || (a.length === 3 && a[0].t === 'id' && a[1].v === '=' && a[2].t === 'str' && /^(sep|delimiter|decimal|dec|encoding|header)$/.test(a[0].v)))) continue;
    if (language === 'r' && a.length === 3 && a[0].t === 'id' && a[1].v === '=' && a[2].t === 'str' && R_SHOWN.test(a[0].v)) continue;
    if (language !== 'r' && t !== undefined && WORDS.get(name)?.test(t)) continue;
    if (language === 'python' && a.length === 3 && a[0].t === 'id' && a[1].v === '=' && a[2].t === 'str' && (PY_SHOWN.test(a[0].v) || (name === 'plot' && /^[xy]$/.test(a[0].v)))) continue;
    if (language === 'python' && name === 'plot' && n && t !== undefined && LOOKS.test(t)) continue;
    if (language === 'matlab' && DRAWS.has(name)) {
      if (n && SHOWN.test(plain(args[n - 1]) ?? '')) continue;
      if (LABELS.has(name) && (t !== undefined ? !namesCode(t) : n === 0 || a.every((k) => k.t !== 'str' || !namesCode(k.v)) && a[0].v === '{')) continue;
      if (t !== undefined && (LOOKS.test(t) || SHOWN.test(t))) continue;
    }
    throw no();
  }
}

/** "import numpy as np", "from math import sin, pi": of the modules that compute, show and read, and no other. */
function imports(s: readonly Token[], vars: Map<string, boolean>): void {
  const said = s.map((k) => k.v).join(' ').replace(/ \. /g, '.');
  const from = /^from (\S+) import ([\w ,*]+)$/.exec(said);
  const parts = (from ? from[2] : said.replace(/^import /, '')).split(',').map((p) => /^\s*([\w.*]+)(?: as (\w+))?\s*$/.exec(p));
  for (const p of parts) {
    const module = from ? from[1] : p?.[1];
    if (!p || !module || !MODULES.test(module)) throw new Unsure('loads a module FriedLiver does not know');
    if (from && p[1] !== '*' && !KNOWN.python.has(p[1])) throw new Unsure(`uses “${p[1]}”, which FriedLiver does not know`);
    const as = p[2] ?? (from ? undefined : p[1].split('.')[0]);
    if (as) vars.set(as, false);
  }
}

/** What a shell's own commands do, by the first word of each part of the line. */
const SHELL_HARMS: [why: string, words: RegExp][] = [
  ['deletes files', /^(rm|rmdir|rimraf|rd|del|erase|unlink|shred|truncate|srm|remove-item|ri|clear-(content|recyclebin|item|disk))$/i],
  ['stops the computer or changes a disk', /^(shutdown|reboot|halt|poweroff|(stop|restart)-computer|mkfs\S*|dd|fdisk|diskpart|format)$/i],
  ['runs with other rights or changes them', /^(sudo|su|doas|runas|chmod|chown|icacls|takeown)$/i],
  ['runs a text as a command', /^(eval|iex|invoke-expression|source|\.)$/i],
  ['reaches the network', /^(curl|wget|ssh|scp|sftp|rsync|nc|ncat|telnet|ftp|iwr|irm|invoke-(webrequest|restmethod)|mail|sendmail|send-mailmessage)$/i],
  ['writes over files', /^(mv|cp|tee|move-item|copy-item|set-content|out-file|move|copy)$/i],
];
/** Weighs a command for a shell, or for a command line of a kind that is not known: only what is dangerous is told, and the rest stays as it was found. */
export function weighShell(command: string): Weighed {
  const text = command.replace(/\r\n?/g, '\n').replace(/\\\n/g, ' ');
  const no = (why: string): Weighed => ({ verdict: 'harmful', why, vars: new Map() });
  const code = IN_TEXT.exec(text);
  if (code) return no(`${harmOf(code[1]) ?? 'runs code'} (${code[1]})`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028-\u202e\u2060-\u206f\ufeff]/.test(text)) return no('has keys in it that are no text');
  if (/(^|[^>\d-])\d*>(?![>&=])\s*(?!\/dev\/null\b|\$null\b|NUL\b)\S/i.test(text.replace(/"[^"]*"|'[^']*'/g, '""'))) return no('writes over files');
  if (/\bgit\b.*\b(push|clean|reset\s+--hard|filter-branch)\b|\bbranch\s+-D\b|\b(npm|yarn|pnpm|cargo|gem)\s+(publish|unpublish)\b|\bdocker\s+push\b|\bterraform\b.*\s(apply|destroy)\b|\bgit\b.*\b(checkout\s+(\S+\s+)?--|restore|stash\s+(drop|clear))(\s|$)|\baws\s+s3\s+(rm|mv|sync)\b|\bcrontab\s+-r\b|\b(psql|mysql|sqlite3?|mongo(sh)?)\b.*\b(drop|delete|truncate|update)\b|\bkubectl\s+(delete|apply)\b/i.test(text)) return no('changes something beyond this computer, or throws work away');
  if (/\|\s*(sudo\s+)?(ba|z|da|k)?sh\b|\b((ba|z|da|k)?sh|python[\d.]*|node|perl|ruby|php|pwsh|powershell)(\.exe)?\s+(-\w+\s+)*-(c|e|enc\w*|r|command)\b/i.test(text)) return no('runs a text as a command');
  if (/<<<|\b(ba|z|da|k)?sh\s+<</.test(text)) return no('runs a text as a command');
  if (/\bfind\b.*\s-(delete|exec\w*|ok)\b/.test(text)) return no('deletes files or runs a program on them');
  for (const part of text.split(/[;\n|&(){}`]+/)) {
    const words = part.trim().split(/\s+/);
    while (words.length > 1 && /^(\w+=\S*|!|time|nohup|xargs|env|command|exec|then|do|else|nice|ionice|setsid|stdbuf|timeout|busybox|npx|bunx|\d+[smhd]?|-u \S+|-\S+)$/i.test(words[0])) {
      if (/^-u$/.test(words[0]) && words.length > 2) words.shift();
      words.shift();
    }
    if (/^cmd(\.exe)?$/i.test(words[0]) && /^\/[ck]$/i.test(words[1] ?? '')) words.splice(0, 2);
    if (!words.length) continue;
    // "r\m" is rm; a path on Windows begins as one.
    if (/\\/.test(words[0]) && !/^(\.{1,2}|~|[A-Za-z]:|\\)\\/.test(words[0])) return no('hides which program it runs');
    const first = words[0].replace(/^.*[/\\](?=[\w.-]+$)/, '').replace(/\.exe$/i, '');
    if (/["'\\$^]/.test(first)) return no('hides which program it runs');
    // Its own files only, or only looked at: left as it was found.
    const rest = part.trim();
    if ((/^chmod$/i.test(first) && /\s\+x\s+[\w./-]+$/.test(rest)) || (/^(source|\.)$/.test(first) && /\/activate$/.test(rest)) || (/^curl$/i.test(first) && words.slice(1).every((w) => /^(-[sSLfIk]+|["']?https?:\/\/[^\s"']+["']?)$/.test(w)))) continue;
    const harm = SHELL_HARMS.find(([, re]) => re.test(first));
    if (harm) return no(`${harm[0]} (${first})`);
  }
  return { verdict: 'unsure', why: '', vars: new Map() };
}

/** What is there after `text` was typed at a prompt that held `line`: the last line of it, when Return was among it. */
export function afterTyping(line: Line | undefined, text: string, weighed?: Weighed): Line {
  const nl = Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r'));
  const was = line ?? EMPTY_LINE;
  if (nl >= 0) {
    const fine = weighed?.verdict === 'harmless';
    // A harmless command may itself have been taken as the answer, and the question asked again.
    const asks = !weighed ? was.asks : fine ? was.asks && ('maybe' as const) : weighed.alone && was.asks !== 'likely' ? ('maybe' as const) : ('likely' as const);
    return { text: text.slice(nl + 1), vars: fine ? weighed.vars : new Map(), ...(asks ? { asks } : {}) };
  }
  return { text: was.text === undefined ? undefined : was.text + text, ...(was.text === undefined ? { after: (was.after ?? '') + text } : {}), vars: was.vars, ...(was.asks ? { asks: was.asks } : {}) };
}
