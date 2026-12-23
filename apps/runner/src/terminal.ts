/**
 * Interactive shells. A small Python bridge runs inside the sandbox, owns the
 * pseudo-terminal, and reads JSON lines on stdin: {"i": "typed text"} or {"r": [cols, rows]}.
 */
const BRIDGE = `
import fcntl, json, os, pty, select, signal, struct, sys, termios
pid, fd = pty.fork()
if pid == 0:
    os.environ["TERM"] = "xterm-256color"
    os.environ["HISTFILE"] = "/tmp/.bash_history"  # keep shell history out of the workspace
    os.environ["PS1"] = "\\\\w\\\\$ "
    shell = "/bin/bash" if os.path.exists("/bin/bash") else "/bin/sh"
    os.execv(shell, [shell, "-i"])
def resize(cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
resize(int(sys.argv[1]), int(sys.argv[2]))
pending = b""
while True:
    ready = select.select([0, fd], [], [])[0]
    if fd in ready:
        try:
            data = os.read(fd, 65536)
        except OSError:
            break
        if not data:
            break
        os.write(1, data)
    if 0 in ready:
        chunk = os.read(0, 65536)
        if not chunk:
            os.kill(pid, signal.SIGKILL)
            break
        *lines, pending = (pending + chunk).split(b"\\n")
        for line in lines:
            message = json.loads(line)
            if "r" in message:
                resize(*message["r"])
                continue
            data = message["i"].encode()
            while data:
                data = data[os.write(fd, data):]
sys.exit(max(0, os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])))
`;

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

export const terminalCommand = (cols: number, rows: number) => `exec python3 -u -c ${quote(BRIDGE)} ${cols} ${rows}`;
