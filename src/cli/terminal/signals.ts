import type { SignalListener } from './types.js';

export function listenForSignals(signals: readonly NodeJS.Signals[]): SignalListener {
    const controller = new AbortController();
    let received: NodeJS.Signals | undefined;
    const onSignal = (signal: NodeJS.Signals): void => {
        received ??= signal;
        controller.abort();
    };
    for (const signal of signals) process.on(signal, onSignal);
    return {
        signal: controller.signal,
        receivedSignal: () => received,
        stop: () => {
            for (const signal of signals) process.off(signal, onSignal);
        },
    };
}
