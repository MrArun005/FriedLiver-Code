// The Windows setup (patch 0035): FriedLiver is not registered for .txt and the other common types unless the person
// ticks "associate with files": registering made Windows ask "Select an app to open this file" the next time one was
// opened. build.yml's windows-install job checks the built setup itself.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('file associations in the Windows setup', () => {
  it('leaves "associate with files" unticked by default', () => {
    const patch = fs.readFileSync(path.join(__dirname, '..', 'patches', '0035-file-associations-opt-in.patch'), 'utf8').replace(/\r\n/g, '\n');
    expect(patch).toContain('diff --git a/build/win32/code.iss b/build/win32/code.iss');
    expect(patch).toMatch(/^-Name: "associatewithfiles"; Description: "\{cm:AssociateWithFiles,\{#NameShort\}\}"; GroupDescription: "\{cm:Other\}"$/m);
    expect(patch).toMatch(/^\+Name: "associatewithfiles"; Description: "\{cm:AssociateWithFiles,\{#NameShort\}\}"; GroupDescription: "\{cm:Other\}"; Flags: unchecked$/m);
  });
});
