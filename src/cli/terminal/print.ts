export function printResult(text: string): void {
    process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
}

export function printMessage(text: string): void {
    process.stderr.write(text.endsWith('\n') ? text : `${text}\n`);
}
