import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';

/** pen's command, as built in dist/ (integration tests build first). */
export const PEN = join(import.meta.dirname, '..', '..', 'bin', 'pen.js');

/** The variables a pen run in a test terminal needs: this test file's folders and stub tools. */
function testEnv(): string[] {
  const names = ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'PEN_TOOLS_VOLUME', 'PATH', 'HOME'];
  return names.filter((name) => process.env[name]).flatMap((name) => ['-e', `${name}=${process.env[name]}`]);
}

/** A real terminal (a tmux session) running pen, so Claude gets a TTY and closing it sends a hangup. */
export class Terminal {
  constructor(readonly session: string) {}

  static open(session: string, penArgs: string[]): Terminal {
    const quoted = penArgs.map((arg) => `'${arg.replaceAll("'", "'\\''")}'`).join(' ');
    execFileSync('tmux', [
      'new-session', '-d', '-s', session, '-x', '150', '-y', '40', ...testEnv(),
      // The trap keeps this shell alive on Ctrl-C (pen itself gets the default handling).
      `trap true INT; node ${PEN} ${quoted}; echo "PEN_EXIT=$?"; sleep 600`,
    ]);
    return new Terminal(session);
  }

  screen(): string {
    return execFileSync('tmux', ['capture-pane', '-p', '-t', this.session], { encoding: 'utf8' });
  }

  keys(...keys: string[]): void {
    execFileSync('tmux', ['send-keys', '-t', this.session, ...keys]);
  }

  /** Types a line and presses Enter. */
  type(line: string): void {
    this.keys('-l', line);
    this.keys('Enter');
  }

  /** Waits until the screen shows `text`, failing with the screen after `seconds`. */
  async waitFor(text: string | RegExp, seconds = 600): Promise<string> {
    const deadline = Date.now() + seconds * 1000;
    for (;;) {
      const screen = this.screen();
      if (typeof text === 'string' ? screen.includes(text) : text.test(screen)) return screen;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${text} on:\n${screen}`);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  /** Closes the terminal, as closing its window would. */
  close(): void {
    spawnSync('tmux', ['kill-session', '-t', this.session], { stdio: 'ignore' });
  }
}
