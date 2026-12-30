import 'react';

declare module 'react' {
  /** Our custom properties, set from code (`--cols`, `--value`). */
  interface CSSProperties {
    [name: `--${string}`]: string | number | undefined;
  }
}
