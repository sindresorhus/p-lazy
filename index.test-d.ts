import {expectTypeOf, expectError} from 'nz';
import PLazy from './index.js';

const lazyPromise = new PLazy<string>((resolve, reject) => {
	if (true) { // eslint-disable-line no-constant-condition
		reject(new Error('fixture'));
	} else {
		resolve('foo');
	}
});

expectTypeOf(lazyPromise).toBe<PLazy<string>>();
expectTypeOf(PLazy.from(async () => 1)).toBe<PLazy<number>>();
expectTypeOf(PLazy.from(() => 1)).toBe<PLazy<number>>();
expectTypeOf(PLazy.resolve(1)).toBe<PLazy<number>>();
expectTypeOf(PLazy.resolve()).toBe<PLazy<void>>();
expectTypeOf(PLazy.resolve(undefined)).toBe<PLazy<undefined>>();
expectError(PLazy.resolve<number>());
expectError(PLazy.resolve<number>(undefined));
expectTypeOf(PLazy.reject(new Error('fixture'))).toBe<PLazy<never>>();
expectTypeOf(PLazy.reject<number>(new Error('fixture'))).toBe<PLazy<number>>();

declare const mixedValue: number | Promise<string>;
const makeMixedValue = (): number | Promise<string> => mixedValue;
expectTypeOf(PLazy.resolve(mixedValue)).toBe<PLazy<number | string>>();
expectTypeOf(PLazy.from(makeMixedValue)).toBe<PLazy<number | string>>();
expectTypeOf(PLazy.try(makeMixedValue)).toBe<PLazy<number | string>>();
expectTypeOf(PLazy.from<number>(async () => 1)).toBe<PLazy<number>>();

declare const maybeThenable: PromiseLike<number> | undefined;
expectTypeOf(PLazy.resolve(maybeThenable)).toBe<PLazy<number | undefined>>();
expectTypeOf(PLazy.from(() => maybeThenable)).toBe<PLazy<number | undefined>>();
expectTypeOf(PLazy.try(() => maybeThenable)).toBe<PLazy<number | undefined>>();

declare const mixedValues: Set<number | PromiseLike<string>>;
expectTypeOf(PLazy.all(mixedValues)).toBe<PLazy<Array<number | string>>>();
expectTypeOf(PLazy.allSettled(mixedValues)).toBe<PLazy<Array<PromiseSettledResult<number | string>>>>();
expectTypeOf(PLazy.race(mixedValues)).toBe<PLazy<number | string>>();
expectTypeOf(PLazy.any(mixedValues)).toBe<PLazy<number | string>>();
const promisedNumbers = new Set([Promise.resolve(1)]);
expectTypeOf(PLazy.all<number>(promisedNumbers)).toBe<PLazy<number[]>>();

expectTypeOf(PLazy.all([1, Promise.resolve(2)])).toBe<PLazy<[number, number]>>();
expectTypeOf(PLazy.allSettled([1, Promise.resolve(2)])).toBe<PLazy<[PromiseSettledResult<number>, PromiseSettledResult<number>]>>();
expectTypeOf(PLazy.race([1, Promise.resolve(2)])).toBe<PLazy<number>>();
expectTypeOf(PLazy.any([1, Promise.resolve(2)])).toBe<PLazy<number>>();
expectTypeOf(PLazy.try(() => 1)).toBe<PLazy<number>>();
expectTypeOf(PLazy.withResolvers<number>().promise).toBe<PLazy<number>>();
expectTypeOf(PLazy.withResolvers<number>().resolve).toBe<(value: number | PromiseLike<number>) => void>();
expectTypeOf(PLazy.withResolvers<number>().reject).toBe<(reason?: unknown) => void>();

declare function makeValue(): Promise<number> | number;
expectTypeOf(PLazy.from(makeValue)).toBe<PLazy<number>>();

declare function add(a: number, b: number): number;

expectTypeOf(PLazy.try(add, 1, 2)).toBe<PLazy<number>>();
expectError(PLazy.try(add, 1));
expectError(PLazy.try(add, 1, 'two'));

// Native accepts heterogeneous arrays; the combinators must too.
expectTypeOf(PLazy.all([1, Promise.resolve('a')])).toBe<PLazy<[number, string]>>();
expectTypeOf(PLazy.race([Promise.resolve(1), 'a'])).toBe<PLazy<number | string>>();
expectTypeOf(PLazy.any([Promise.resolve(1), 'a'])).toBe<PLazy<number | string>>();
expectTypeOf(PLazy.allSettled([Promise.resolve(1), 'a'])).toBe<PLazy<[PromiseSettledResult<number>, PromiseSettledResult<string>]>>();
expectTypeOf(PLazy.all(new Set([1, 2]))).toBe<PLazy<number[]>>();

// Array literals must infer a tuple, the same as the `Promise` statics, not a widened array.
expectTypeOf(PLazy.all([1, 2])).toBe<PLazy<[number, number]>>();
expectTypeOf(PLazy.all([[1], [2]])).toBe<PLazy<[number[], number[]]>>();
// eslint-disable-next-line @typescript-eslint/no-restricted-types -- The point of the assertion is the empty tuple
expectTypeOf(PLazy.all([])).toBe<PLazy<[]>>();
expectTypeOf(PLazy.allSettled(new Set([1]))).toBe<PLazy<Array<PromiseSettledResult<number>>>>();
expectTypeOf(PLazy.allSettled([1, 2])).toBe<PLazy<[PromiseSettledResult<number>, PromiseSettledResult<number>]>>();
expectTypeOf(PLazy.race([1, 2])).toBe<PLazy<number>>();
expectTypeOf(PLazy.any([1, 2])).toBe<PLazy<number>>();
expectTypeOf(PLazy.race([])).toBe<PLazy<never>>();
expectTypeOf(PLazy.any([])).toBe<PLazy<never>>();
