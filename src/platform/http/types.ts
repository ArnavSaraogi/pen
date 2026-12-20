export interface HttpGetParams {
    readonly url: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly serviceName: string;
}
