export enum Access {
    Working = 'working',
    NotInstalled = 'not-installed',
    NeedsSudo = 'needs-sudo',
    NotRunning = 'not-running',
    Broken = 'broken',
}

export type Versions =
    | {
          readonly access: Access.Working;
          readonly server: string;
          readonly buildx: string | undefined;
          readonly compose: string | undefined;
      }
    | { readonly access: Access.NotInstalled | Access.NeedsSudo | Access.NotRunning }
    | { readonly access: Access.Broken; readonly error: string };
