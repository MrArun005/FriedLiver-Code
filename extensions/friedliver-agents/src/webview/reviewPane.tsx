// The changes a chat made, beside it on its page: every file with its changed lines, read top to bottom. The chat keeps
// its own column, so "do this one differently" is said where the change is seen.
import type { FileChanges } from '../shared/diff';
import { basename } from '../shared/model';
import { relativePath } from '../shared/view';
import { send } from './common';
import { PlainButton, cx } from './ui';

const OP = { ' ': undefined, '+': 'add', '-': 'del' } as const;

export function ReviewPane({ files, cwd }: { files: FileChanges[]; cwd: string }) {
  return (
    <section className="review-pane" aria-label="Changes" tabIndex={0}>
      {files.map((f) => {
        const name = relativePath(cwd, f.path);
        return (
          <article key={f.path} aria-label={name}>
            <PlainButton className="review-file" title={`Open ${f.path}`} onClick={() => send({ type: 'openFile', path: f.path })}>
              <span className="changes-name">
                <span className="changes-dir">{name.slice(0, name.length - basename(name).length)}</span>
                {basename(name)}
              </span>
              <span className="stats">
                <span className="plus">+{f.added}</span> <span className="minus">−{f.removed}</span>
              </span>
            </PlainButton>
            <div className="review-lines">
              {f.lines.map((l, i) => (
                <div key={i} className={cx('review-line', l.gap && 'review-gap')} data-op={OP[l.op]}>
                  <span className="review-n">{l.n}</span>
                  <span>{l.text || ' '}</span>
                </div>
              ))}
              {f.more > 0 && <div className="review-more">{f.more} more changed lines. Open the file to see them.</div>}
            </div>
          </article>
        );
      })}
    </section>
  );
}
