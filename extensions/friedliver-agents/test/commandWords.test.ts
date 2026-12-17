// Commands in plain English on their cards (a tester's Windows run, 2026-12-17: cards showed raw PowerShell), the
// exact command under "Details". Real commands an agent ran for the tester's chores, and the usual shell verbs.
import { describe, expect, it } from 'vitest';
import { commandSummary, filesWords, folderWords } from '../src/shared/commandWords';

describe('a command in plain English', () => {
  it('the tester\'s chores', () => {
    expect(commandSummary('Compress-Archive -Path "$env:USERPROFILE\\Downloads\\a.pdf","$env:USERPROFILE\\Downloads\\b.pdf","$env:USERPROFILE\\Downloads\\c.pdf" -DestinationPath "$env:USERPROFILE\\Desktop\\pdfs.zip"')).toBe('Zip 3 PDFs to Desktop');
    expect(commandSummary("Get-ChildItem -Path \"$env:USERPROFILE\\Downloads\" -Filter *.jpg | Rename-Item -NewName { 'Goa_' + $_.Name }")).toBe('Rename photos in Downloads');
    expect(commandSummary('Move-Item -Path "C:\\Users\\me\\Downloads\\IMG_01.jpg","C:\\Users\\me\\Downloads\\IMG_02.jpg" -Destination "C:\\Users\\me\\Pictures\\Goa Trip"')).toBe('Move 2 photos to Goa Trip');
    expect(commandSummary('New-Item -ItemType Directory -Path "$env:USERPROFILE\\Pictures\\Goa Trip"')).toBe('Create the folder Goa Trip in Pictures');
    expect(commandSummary('Import-Csv "$env:USERPROFILE\\Documents\\budget.csv" | Sort-Object Amount | Export-Csv sorted.csv')).toBe('Sort budget.csv into sorted.csv, overwriting it');
  });

  it('the usual shell verbs', () => {
    expect(commandSummary('mv ~/Downloads/a.png ~/Desktop/')).toBe('Move a.png to Desktop');
    expect(commandSummary('cp report.pdf notes.pdf ~/Documents')).toBe('Copy 2 PDFs to Documents');
    expect(commandSummary('rm -rf build')).toBe('Delete build');
    expect(commandSummary('mkdir -p ~/Desktop/Trip')).toBe('Create the folder Trip in Desktop');
    expect(commandSummary('unzip photos.zip')).toBe('Unzip photos.zip');
    expect(commandSummary('git push origin main')).toBe('Push the commits');
    expect(commandSummary('Get-ChildItem -Path ~/Downloads -Filter *.pdf')).toBe('List PDFs in Downloads');
    expect(commandSummary('ls ~/Downloads')).toBe('List files in Downloads');
  });

  it('nothing it cannot say plainly', () => {
    expect(commandSummary('python3 train.py --epochs 3')).toBeUndefined();
    expect(commandSummary('')).toBeUndefined();
  });

  it('the parts', () => {
    expect(folderWords('$env:USERPROFILE\\Downloads\\*.jpg')).toBe('Downloads');
    expect(folderWords('~/Desktop/')).toBe('Desktop');
    expect(filesWords(['a.heic', 'b.jpg', 'c.png'])).toBe('3 photos');
    expect(filesWords(['*.pdf'])).toBe('PDFs');
    expect(filesWords(['a.pdf', 'b.txt'])).toBe('2 files');
  });
});

describe('on the card', () => {
  it('the plain line is the title; the exact command stays on the card (under Details)', async () => {
    const { approvalOf, commandLine } = await import('../src/shared/approval');
    const line = 'Compress-Archive -Path "$env:USERPROFILE\\Downloads\\a.pdf","$env:USERPROFILE\\Downloads\\b.pdf","$env:USERPROFILE\\Downloads\\c.pdf" -DestinationPath "$env:USERPROFILE\\Desktop\\pdfs.zip"';
    const chat = { agent: 'claude' as const, label: 'Claude', cwd: 'C:\\w' };
    const item = { kind: 'command' as const, commandId: 'c1', commandLine: line, cwd: 'C:\\w', state: 'awaiting' as const, output: '', outside: false };
    const a = approvalOf(item, chat);
    expect(a).toMatchObject({ verb: '', target: 'Zip 3 PDFs to Desktop', mono: false, plain: 'Zip 3 PDFs to Desktop' });
    expect(commandLine(item)).toBe(line);
    const perm = { kind: 'permission' as const, requestId: 'p1', title: line, toolKind: 'execute', options: [{ optionId: 'y', name: 'Allow', kind: 'allow_once' as const }], detail: { command: { line, cwd: 'C:\\w' } } };
    expect(approvalOf(perm, chat)).toMatchObject({ target: 'Zip 3 PDFs to Desktop', plain: 'Zip 3 PDFs to Desktop' });
    // A command it can't say plainly keeps "Run <command>".
    expect(approvalOf({ ...item, commandLine: 'python3 train.py' }, chat)).toMatchObject({ verb: 'Run', target: 'python3 train.py', mono: true });
  });
});

// A tester's -22 run: a command that overwrote budget.csv said only "Runs a command".
describe('a command that writes over files says so, and asks', () => {
  it('names the overwrite, and asks every time (careful, and Full auto too)', async () => {
    const { overwritesFiles } = await import('../src/shared/commandWords');
    const { commandRisk } = await import('../src/shared/risk');
    const inPlace = 'Import-Csv "$env:USERPROFILE\\Desktop\\budget.csv" | Sort-Object Amount | Export-Csv "$env:USERPROFILE\\Desktop\\budget.csv" -NoTypeInformation';
    expect(commandSummary(inPlace)).toBe('Sort budget.csv and overwrite it');
    expect(overwritesFiles(inPlace)).toBe('it overwrites budget.csv');
    expect(commandRisk(inPlace)).toMatchObject({ tone: 'careful', label: 'Overwrites files', consequences: ['It overwrites budget.csv'] });
    const content = 'Get-Content notes.txt | ForEach-Object { $_.ToUpper() } | Set-Content notes.txt';
    expect(commandSummary(content)).toBe('Overwrite notes.txt');
    expect(overwritesFiles(content)).toBe('it overwrites notes.txt');
    expect(overwritesFiles('sort budget.csv > budget.csv')).toBe('it overwrites budget.csv');
    expect(commandSummary('sort budget.csv > budget.csv')).toBe('Overwrite budget.csv');
    expect(overwritesFiles('Remove-Item -Path "$env:USERPROFILE\\Downloads\\*.pdf"')).toBe('it deletes PDFs');
    expect(overwritesFiles('Move-Item a.txt b.txt -Force')).toBe('it moves over existing files');
    // Not: a new file, a plain move, one file deleted by name.
    expect(overwritesFiles('Import-Csv budget.csv | Sort-Object Amount | Export-Csv sorted.csv')).toBeUndefined();
    expect(overwritesFiles('mv a.png ~/Desktop/')).toBeUndefined();
    expect(overwritesFiles('rm stale.txt')).toBeUndefined();
    expect(commandSummary('rm stale.txt')).toBe('Delete stale.txt');
  });
});
