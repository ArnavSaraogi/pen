export type StringEnum = Readonly<Record<string, string>>;

export interface FindEnumMemberParams<Enum extends StringEnum> {
    readonly enumObject: Enum;
    readonly value: string;
}
