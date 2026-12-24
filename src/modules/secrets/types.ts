export type Secrets = Readonly<Record<string, string>>;

export interface SaveSecretParams {
    readonly name: string;
    readonly value: string;
}
