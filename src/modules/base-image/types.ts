export interface Machine {
    readonly platform: string;
    readonly arch: string;
    readonly userId: number | undefined;
}

export enum BaseImageStep {
    Downloading = 'downloading-base-image',
    LookingForUpdate = 'looking-for-base-image-update',
}

export interface BaseImageProgress {
    readonly step: BaseImageStep;
}

export interface DownloadBaseImageIfMissingParams {
    readonly onProgress: (progress: BaseImageProgress) => void;
}

export type UpdateBaseImageParams = DownloadBaseImageIfMissingParams;

export interface UpdateBaseImageResult {
    readonly isChanged: boolean;
}
