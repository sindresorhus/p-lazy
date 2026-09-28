// Infer the input type before unwrapping it, while also accepting a promise when the value type is given explicitly.
type ValueOrPromise<ValueType> = ValueType | NoInfer<PromiseLike<ValueType>>;

/**
Create a lazy promise that defers execution until it's awaited or when `.then()`, `.catch()`, or `.finally()` is called.

`then()`, `catch()`, and `finally()` return plain promises and ignore arguments that are not functions. When called on a subclass, the static methods create instances of that subclass at runtime. TypeScript types these instances as `PLazy`.

You can call `from()`, `resolve()`, and `reject()` as standalone functions.

Await a lazy promise or call its own methods. `Promise.prototype.then.call(lazyPromise, …)` throws, and `Promise.prototype.finally.call(lazyPromise, …)` returns a rejected promise. Both try to create a `PLazy` whose executor never runs.

`all()`, `allSettled()`, `race()`, and `any()` read their inputs when the result starts. Changes to an array or `Set` before that point affect the result. They use native `Promise.resolve()` for each input, including when you call them on a subclass.
*/
export default class PLazy<ValueType> extends Promise<ValueType> { // eslint-disable-line @typescript-eslint/naming-convention
	/**
	Create a `PLazy` promise from a function that returns a value or a promise.

	@example
	```
	import PLazy from 'p-lazy';

	const lazyPromise = PLazy.from(() => '🦄');

	console.log(await lazyPromise);
	//=> '🦄'
	```
	*/
	static from<ValueType>(function_: () => ValueOrPromise<ValueType>): PLazy<Awaited<ValueType>>;

	/**
	Create a `PLazy` promise that is resolved with the given `value`, or the promise passed as `value`.

	If `value` is omitted, the promise resolves with `undefined`.

	If `value` is already a promise of the same constructor, it is returned as is. A promise from a subclass is wrapped, the same as `Promise.resolve()` does.

	@example
	```
	import PLazy from 'p-lazy';

	const lazyPromise = PLazy.resolve('🦄');

	console.log(await lazyPromise);
	//=> '🦄'
	```
	*/
	static resolve(): PLazy<void>;
	static resolve<ValueType>(value: ValueOrPromise<ValueType>): PLazy<Awaited<ValueType>>;

	/**
	Create a `PLazy` promise that is rejected with the given `reason`.

	@example
	```
	import PLazy from 'p-lazy';

	const lazyPromise = PLazy.reject(new Error('🦄'));

	try {
		await lazyPromise;
	} catch (error) {
		console.log(error.message);
		//=> '🦄'
	}
	```
	*/
	static reject<ValueType = never>(reason?: unknown): PLazy<ValueType>;

	/**
	Same as `Promise.all()`, but returns a `PLazy` promise.

	@example
	```
	import PLazy from 'p-lazy';

	const lazyPromise = PLazy.all([1, Promise.resolve(2)]);

	console.log(await lazyPromise);
	//=> [1, 2]
	```
	*/
	// `all` and `allSettled` use `| []` to infer tuples like the native statics. `race` and `any` only need the element type.
	// eslint-disable-next-line @typescript-eslint/no-restricted-types
	static all<Values extends readonly unknown[] | []>(values: Values): PLazy<{-readonly [Key in keyof Values]: Awaited<Values[Key]>}>;
	static all<ValueType>(values: Iterable<ValueOrPromise<ValueType>>): PLazy<Array<Awaited<ValueType>>>;

	/**
	Same as `Promise.allSettled()`, but returns a `PLazy` promise.

	@example
	```
	import PLazy from 'p-lazy';

	const lazyPromise = PLazy.allSettled([Promise.resolve(1)]);

	console.log(await lazyPromise);
	//=> [{status: 'fulfilled', value: 1}]
	```
	*/
	// eslint-disable-next-line @typescript-eslint/no-restricted-types -- Needed for the same tuple inference as `all`
	static allSettled<Values extends readonly unknown[] | []>(values: Values): PLazy<{-readonly [Key in keyof Values]: PromiseSettledResult<Awaited<Values[Key]>>}>;
	static allSettled<ValueType>(values: Iterable<ValueOrPromise<ValueType>>): PLazy<Array<PromiseSettledResult<Awaited<ValueType>>>>;

	/**
	Same as `Promise.race()`, but returns a `PLazy` promise.

	@example
	```
	import PLazy from 'p-lazy';

	const lazyPromise = PLazy.race([PLazy.resolve(1), PLazy.resolve(2)]);

	console.log(await lazyPromise);
	//=> 1
	```
	*/
	static race<ValueType>(values: Iterable<ValueOrPromise<ValueType>>): PLazy<Awaited<ValueType>>;

	/**
	Same as `Promise.any()`, but returns a `PLazy` promise.

	@example
	```
	import PLazy from 'p-lazy';

	const lazyPromise = PLazy.any([PLazy.reject(new Error('nope')), PLazy.resolve(1)]);

	console.log(await lazyPromise);
	//=> 1
	```
	*/
	static any<ValueType>(values: Iterable<ValueOrPromise<ValueType>>): PLazy<Awaited<ValueType>>;

	/**
	Same as `Promise.try()`, but returns a `PLazy` promise. Extra arguments are forwarded to `function_`.

	@example
	```
	import PLazy from 'p-lazy';

	const lazyPromise = PLazy.try(() => JSON.parse('{"foo": "bar"}'));

	console.log(await lazyPromise);
	//=> {foo: 'bar'}
	```
	*/
	static try<ValueType, Values extends unknown[]>(function_: (...values: Values) => ValueOrPromise<ValueType>, ...values: Values): PLazy<Awaited<ValueType>>;

	/**
	Same as `Promise.withResolvers()`, but `promise` is a `PLazy` promise, so it is lazy and the settlement is buffered until it starts.

	Resolving with the returned `promise` rejects with a chaining cycle error, as `Promise.withResolvers()` does.

	@example
	```
	import PLazy from 'p-lazy';

	const {promise, resolve} = PLazy.withResolvers();

	resolve('🦄');

	console.log(await promise);
	//=> '🦄'
	```
	*/
	static withResolvers<ValueType>(): {
		/**
		The lazy promise controlled by `resolve` and `reject`.
		*/
		promise: PLazy<ValueType>;

		/**
		Settle `promise` with `value`, or with the value of the promise passed as `value`.
		*/
		resolve: (value: ValueType | PromiseLike<ValueType>) => void;

		/**
		Reject `promise` with `reason`.
		*/
		reject: (reason?: unknown) => void;
	};
}
