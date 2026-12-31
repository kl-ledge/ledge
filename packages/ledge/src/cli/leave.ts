/** Resolves once all that was written to `stream` has left, or its reader is gone (EPIPE: `ledge status | head`). */
function written(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise(resolve => {
    // Never taken off: the error of a closed pipe comes after its write's callback, and would end the process with a stack.
    stream.on('error', () => resolve());
    stream.write('', () => resolve());
  });
}

/**
 * Ends the process with `code` once its output is written: a pipe takes 64 KB at a time, and `process.exit` alone drops the rest.
 * It exits by itself, not by letting the event loop empty: a command may leave a handle open.
 */
export async function leave(code: number): Promise<never> {
  await Promise.all([written(process.stdout), written(process.stderr)]);
  process.exit(code);
}
