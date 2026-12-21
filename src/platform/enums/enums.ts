import type { FindEnumMemberParams, StringEnum } from './types.js';

export function findEnumMember<Enum extends StringEnum>({
    enumObject,
    value,
}: FindEnumMemberParams<Enum>): Enum[keyof Enum] | undefined {
    const values: readonly string[] = Object.values(enumObject);
    return values.includes(value) ? (value as Enum[keyof Enum]) : undefined;
}

export function assertNever(value: never): never {
    throw new Error(`unexpected value: ${String(value)}`);
}
