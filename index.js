// `Promise` names the promise in this error, so match it, since the name is the only clue about which one.
// Reading `constructor` runs user code. A lookup or conversion error must never prevent rejection of the cycle.
const chainingCycleError = promise => {
	let name;

	try {
		name = promise.constructor.name;
	} catch {
		// The name is optional diagnostic information.
	}

	const promiseName = typeof name === 'string' ? name : 'Promise';
	return new TypeError(`Chaining cycle detected for promise #<${promiseName}>`);
};

// Describes a value the way `Promise.try` reports one it could not call. An object is never stringified, because
// running its `toString` can throw and hide the real problem.
const describeUncallable = value => {
	if (value === null) {
		return 'object null';
	}

	const type = typeof value;

	if (type === 'string') {
		return `string ${JSON.stringify(value)}`;
	}

	return (type === 'number' || type === 'boolean') ? `${type} ${String(value)}` : type;
};

const callFunction = (function_, ...values) => {
	if (typeof function_ !== 'function') {
		throw new TypeError(`${describeUncallable(function_)} is not a function`);
	}

	return function_(...values);
};

export default class PLazy extends Promise {
	/* eslint-disable unicorn/class-reference-in-static-methods -- The original factories can be detached, and the combinators need the native constructor */
	static #factoryConstructor(receiver) {
		return typeof receiver === 'function' && Object.prototype.isPrototypeOf.call(PLazy, receiver) ? receiver : PLazy;
	}

	static from(function_) {
		const Constructor = PLazy.#factoryConstructor(this);
		return new Constructor(resolve => {
			resolve(callFunction(function_));
		});
	}

	static resolve(value) {
		const Constructor = PLazy.#factoryConstructor(this);

		// `Promise.resolve` checks the internal promise slot before returning its argument unchanged. The private field serves the same purpose for `PLazy`, since objects that inherit from `PLazy.prototype` and proxies around lazy promises lack that field.
		// `Object` lets the brand check accept primitives. Only a real lazy promise has its `constructor` read, and a throwing getter reaches the caller as it does for `Promise.resolve`.
		if (#promise in new Object(value) && value.constructor === Constructor) {
			return value;
		}

		return new Constructor(resolve => {
			resolve(value);
		});
	}

	static reject(reason) {
		const Constructor = PLazy.#factoryConstructor(this);
		return new Constructor((resolve, reject) => {
			reject(reason);
		});
	}

	// The `Promise` combinators expect the constructor to supply resolve and reject functions immediately. `PLazy` defers that call, so run the native combinators inside `from`.
	// Calling through `super` would still pass the lazy constructor as the receiver.
	static all(values) {
		return this.from(() => Promise.all(values));
	}

	static allSettled(values) {
		return this.from(() => Promise.allSettled(values));
	}

	static race(values) {
		return this.from(() => Promise.race(values));
	}

	static any(values) {
		return this.from(() => Promise.any(values));
	}
	/* eslint-enable unicorn/class-reference-in-static-methods */

	static try(function_, ...values) {
		return this.from(() => callFunction(function_, ...values));
	}

	static withResolvers() {
		// Buffer settlement until the executor supplies its resolvers. This lets a rejection wait until someone uses the promise.
		let settlement;
		let settle = (method, value) => {
			settlement = {method, value};
		};

		const settleOnce = (method, value) => {
			// The first call wins, even if settling the promise runs user code that calls these methods again.
			const settleCurrent = settle;
			settle = undefined;
			settleCurrent?.(method, value);
		};

		const promise = new this((resolve, reject) => {
			const callbacks = {resolve, reject};
			if (settlement) {
				const {method, value} = settlement;
				settlement = undefined;
				callbacks[method](value);
				return;
			}

			// If the promise starts first, retain only the callbacks until an input arrives.
			settle = (method, value) => {
				callbacks[method](value);
			};
		});

		return {
			promise,
			resolve(value) {
				// The executor's resolver already rejects direct self-resolution in `#start`.
				settleOnce('resolve', value);
			},
			reject(reason) {
				settleOnce('reject', reason);
			},
		};
	}

	#executor;
	#promise;

	constructor(executor) {
		// The instance promise must never run the executor, so it is settled here and the real work is deferred to
		// `#start`. `Promise` cannot be constructed without an executor, so a no-op one stands in.
		super(resolve => {
			resolve();
		});

		// The `Promise` constructor reports a bad executor straight away. Without this the mistake only surfaced
		// much later, when the executor was finally run, as a rejected promise.
		if (typeof executor !== 'function') {
			// Only primitives are described, because stringifying an object runs its `toString`, which can throw and
			// replace this `TypeError` with an unrelated error.
			const description = typeof executor === 'object' && executor !== null ? 'an object' : String(executor);
			throw new TypeError(`Promise resolver ${description} is not a function`);
		}

		this.#executor = executor;
	}

	// `#promise` is stored before the executor runs, so an executor that reenters through `.then()`, `.catch()`, or
	// `.finally()` joins the run already in progress instead of starting another one, which recursed without end.
	#start() {
		if (this.#promise) {
			return this.#promise;
		}

		// A pending promise plus its resolvers, so the executor can be run against it after it has been stored.
		const {promise, resolve, reject} = Promise.withResolvers();
		this.#promise = promise;
		// A caller may keep the resolver after it has finished using the lazy promise.
		const reference = new WeakRef(this);

		// A throwing executor must reject the promise, which is what the `Promise` constructor did for us before.
		// The executor is called as a bare function so that `this` is `undefined` inside it, as the `Promise`
		// constructor does, rather than this instance.
		const executor = this.#executor;
		try {
			executor(value => {
				// Resolving with this instance would deadlock: the promise would be waiting on a thenable whose
				// `then` hands back a promise derived from it. `Promise` rejects the same self-resolution.
				const lazyPromise = reference.deref();
				if (lazyPromise && value === lazyPromise) {
					reject(chainingCycleError(lazyPromise));
					return;
				}

				resolve(value);
			}, reject);
		} catch (error) {
			reject(error);
		}

		// A settled lazy promise must not keep its executor, and everything that closure captured, alive for as long
		// as the promise itself is reachable.
		this.#executor = undefined;

		return this.#promise;
	}

	then(onFulfilled, onRejected) {
		// eslint-disable-next-line unicorn/prefer-then-catch -- This overrides `Promise#then`, which takes a rejection handler as its second argument
		return this.#start().then(onFulfilled, onRejected);
	}

	catch(onRejected) {
		return this.#start().catch(onRejected);
	}

	finally(onFinally) {
		return this.#start().finally(onFinally);
	}
}
