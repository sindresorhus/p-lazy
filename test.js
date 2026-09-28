import {setTimeout as delay} from 'node:timers/promises';
import {Readable} from 'node:stream';
import {execFileSync, spawnSync} from 'node:child_process';
import {AsyncLocalStorage} from 'node:async_hooks';
import test from 'node:test';
import assert from 'node:assert/strict';
import PLazy from './index.js';

const fixture = Symbol('fixture');

test('executor resolves', async () => {
	const steps = [];

	const lazyPromise = new PLazy(resolve => {
		steps.push('executor called');
		resolve(fixture);
	});

	steps.push('promise created');

	await delay(50);

	steps.push('then called');

	await lazyPromise.then(value => {
		assert.strictEqual(value, fixture);
		steps.push('then-handler called');
	});

	assert.deepStrictEqual(steps, [
		'promise created',
		'then called',
		'executor called',
		'then-handler called',
	]);
});

test('executor rejects', async () => {
	const fixtureError = new Error('fixture');
	const steps = [];

	const lazyPromise = new PLazy((resolve, reject) => {
		steps.push('executor called');
		reject(fixtureError);
	});

	steps.push('promise created');

	await delay(50);

	steps.push('catch called');

	await lazyPromise.catch(error => {
		assert.strictEqual(error, fixtureError);
		steps.push('catch-handler called');
	});

	assert.deepStrictEqual(steps, [
		'promise created',
		'catch called',
		'executor called',
		'catch-handler called',
	]);
});

test('executor is never called if no `then`', {timeout: 5000}, async () => {
	let isExecutorCalled = false;

	new PLazy(() => { // eslint-disable-line no-new
		isExecutorCalled = true;
	});

	await delay(50);

	assert.strictEqual(isExecutorCalled, false);
});

test('executor is called with only catch handler', async () => {
	const steps = [];

	const lazyPromise = new PLazy(resolve => {
		steps.push('executor called');
		resolve();
	});

	steps.push('promise created');

	await delay(50);

	steps.push('catch called');

	await lazyPromise.catch(() => {});

	assert.deepStrictEqual(steps, [
		'promise created',
		'catch called',
		'executor called',
	]);
});

test('convert promise-returning function to lazy promise', async () => {
	let isCalled = false;

	const lazyPromise = PLazy.from(async () => {
		isCalled = true;
		return fixture;
	});

	assert.ok(lazyPromise instanceof PLazy);
	assert.ok(lazyPromise instanceof Promise);
	assert.strictEqual(isCalled, false);

	assert.strictEqual(await lazyPromise, fixture);
	assert.strictEqual(isCalled, true);
});

test('should have static method `reject` that returns a lazy rejected promise', async () => {
	const fixtureError = new Error('fixture');
	const steps = [];

	const lazyPromise = PLazy.reject(fixtureError);

	steps.push('promise created');

	await delay(50);

	steps.push('catch called');

	await lazyPromise.catch(error => {
		assert.strictEqual(error, fixtureError);
		steps.push('catch-handler called');
	});

	assert.deepStrictEqual(steps, [
		'promise created',
		'catch called',
		'catch-handler called',
	]);
});

test('should have static method `resolve` that returns a lazy resolved promise', async () => {
	const lazyPromise = PLazy.resolve(fixture);

	assert.ok(lazyPromise instanceof PLazy);
	assert.ok(lazyPromise instanceof Promise);

	assert.strictEqual(await lazyPromise, fixture);
});

test('the original static factories work without a receiver', async () => {
	const {from, resolve, reject} = PLazy;
	const lazyPromise = from(() => fixture);

	assert.strictEqual(resolve(lazyPromise), lazyPromise);
	assert.strictEqual(await lazyPromise, fixture);
	assert.strictEqual(await resolve(fixture), fixture);
	await assert.rejects(reject(new Error('fixture')), {message: 'fixture'});
});

test('the original static factories work as methods on a helper object', async () => {
	const helpers = {from: PLazy.from, resolve: PLazy.resolve, reject: PLazy.reject};
	const lazyPromise = helpers.from(() => fixture);

	assert.strictEqual(helpers.resolve(lazyPromise), lazyPromise);
	assert.strictEqual(await lazyPromise, fixture);
	assert.strictEqual(await helpers.resolve(fixture), fixture);
	await assert.rejects(helpers.reject(new Error('fixture')), {message: 'fixture'});
});

test('`PLazy.all` resolves with every value', async () => {
	assert.deepStrictEqual(await PLazy.all([1, Promise.resolve(2)]), [1, 2]);
});

test('`PLazy.allSettled` reports every outcome', async () => {
	assert.deepStrictEqual(await PLazy.allSettled([Promise.resolve(1)]), [{status: 'fulfilled', value: 1}]);
});

test('`PLazy.race` settles with the first value', async () => {
	assert.strictEqual(await PLazy.race([PLazy.resolve('first')]), 'first');
});

test('`PLazy.any` settles with the first fulfilled value', async () => {
	const values = [PLazy.reject(new Error('nope')), PLazy.resolve(1)];
	assert.strictEqual(await PLazy.any(values), 1);
});

test('`PLazy.try` calls the function', async () => {
	assert.strictEqual(await PLazy.try(() => 1), 1);
});

test('`PLazy.withResolvers` resolves the promise', async () => {
	const {promise, resolve} = PLazy.withResolvers();
	resolve(1);
	assert.strictEqual(await promise, 1);
});

test('executor runs only once when `.then` is called reentrantly from the executor', async () => {
	let callCount = 0;
	const lazyPromise = new PLazy(resolve => {
		callCount++;
		// Without the guard this recurses without end, so the failure surfaces as a timeout instead of an assertion.
		assert.ok(callCount <= 3, `executor ran ${callCount} times`);
		resolve(fixture);
		lazyPromise.then(() => {});
	});

	assert.strictEqual(await lazyPromise, fixture);
	assert.strictEqual(callCount, 1);
});

test('executor runs only once when `.catch` is called reentrantly from the executor', async () => {
	let callCount = 0;
	const lazyPromise = new PLazy(resolve => {
		callCount++;
		assert.ok(callCount <= 3, `executor ran ${callCount} times`);
		resolve(fixture);
		lazyPromise.catch(() => {});
	});

	assert.strictEqual(await lazyPromise, fixture);
	assert.strictEqual(callCount, 1);
});

test('executor runs only once when `.finally` is called reentrantly from the executor', async () => {
	let callCount = 0;
	const lazyPromise = new PLazy(resolve => {
		callCount++;
		assert.ok(callCount <= 3, `executor ran ${callCount} times`);
		resolve(fixture);
		lazyPromise.finally(() => {});
	});

	assert.strictEqual(await lazyPromise, fixture);
	assert.strictEqual(callCount, 1);
});

test('native `Promise#then` cannot start a lazy promise', () => {
	// Documented limitation: the native `then` reads the instance promise state directly, so it never runs the
	// executor, and the `PLazy` it would derive is one that never settles. Use `await` or the lazy methods instead.
	let isExecutorCalled = false;
	const lazyPromise = new PLazy(resolve => {
		isExecutorCalled = true;
		resolve(fixture);
	});

	assert.throws(() => {
		Promise.prototype.then.call(lazyPromise, value => value);
	}, {name: 'TypeError', message: 'Promise resolve or reject function is not callable'});

	assert.strictEqual(isExecutorCalled, false);
});

test('native `Promise#catch` still starts a lazy promise', async () => {
	// `Promise#catch` goes through the user-visible `then`, so unlike `Promise#then` it does work.
	const value = await Promise.prototype.catch.call(PLazy.from(() => fixture), () => 'unreachable');
	assert.strictEqual(value, fixture);
});

test('statics return the subclass they are called on', () => {
	class Sub extends PLazy {}

	assert.ok(Sub.from(() => 1) instanceof Sub);
	assert.ok(Sub.resolve(fixture) instanceof Sub);
	assert.ok(Sub.reject(new Error('fixture')) instanceof Sub);
	assert.ok(Sub.all([1]) instanceof Sub);
	assert.ok(Sub.allSettled([1]) instanceof Sub);
	assert.ok(Sub.race([1]) instanceof Sub);
	assert.ok(Sub.any([1]) instanceof Sub);
	assert.ok(Sub.try(() => 1) instanceof Sub);
	assert.ok(Sub.withResolvers().promise instanceof Sub);
});

test('a subclass of a subclass keeps its type', () => {
	class Sub extends PLazy {}
	class SubSub extends Sub {}

	assert.ok(SubSub.from(() => 1) instanceof SubSub);
	assert.ok(SubSub.resolve(fixture) instanceof SubSub);
	assert.ok(SubSub.all([1]) instanceof SubSub);
});

test('`PLazy.resolve` returns the same instance for a matching lazy promise', () => {
	const lazyPromise = PLazy.from(() => fixture);
	assert.strictEqual(PLazy.resolve(lazyPromise), lazyPromise);
});

test('`PLazy.resolve` wraps a lazy promise from a different constructor', async () => {
	class Sub extends PLazy {}
	const subPromise = Sub.from(() => fixture);

	const wrapped = PLazy.resolve(subPromise);

	assert.notStrictEqual(wrapped, subPromise);
	assert.ok(wrapped instanceof PLazy);
	assert.strictEqual(await wrapped, fixture);
});

test('`PLazy.resolve` wraps a native promise', async () => {
	const nativePromise = Promise.resolve(fixture);

	const wrapped = PLazy.resolve(nativePromise);

	assert.notStrictEqual(wrapped, nativePromise);
	assert.ok(wrapped instanceof PLazy);
	assert.strictEqual(await wrapped, fixture);
});

test('`new PLazy` throws immediately for a non-function executor', () => {
	assert.throws(() => new PLazy(42), {message: 'Promise resolver 42 is not a function'});
	assert.throws(() => new PLazy(), {message: 'Promise resolver undefined is not a function'});
	assert.throws(() => new PLazy('nope'), {message: 'Promise resolver nope is not a function'});
});

test('`PLazy.try` forwards arguments to the function', async () => {
	const add = (a, b) => a + b;
	assert.strictEqual(await PLazy.try(add, 1, 2), 3);
});

test('`PLazy.try` rejects when the function throws', async () => {
	const fixtureError = new Error('fixture');
	await assert.rejects(PLazy.try(() => {
		throw fixtureError;
	}), fixtureError);
});

test('the executor is called without a receiver', async () => {
	let receiver;

	const lazyPromise = new PLazy(function (resolve) {
		receiver = this; // eslint-disable-line unicorn/no-this-assignment -- The point of the test is to capture it
		resolve(fixture);
	});

	assert.strictEqual(await lazyPromise, fixture);
	assert.strictEqual(receiver, undefined);
});

test('the executor runs once for a lazy promise used twice in `all`', async () => {
	let callCount = 0;
	const lazyPromise = PLazy.from(() => {
		callCount++;
		return fixture;
	});

	assert.deepStrictEqual(await PLazy.all([lazyPromise, lazyPromise]), [fixture, fixture]);
	assert.strictEqual(callCount, 1);
});

test('the executor runs once across mixed `.then`, `.catch`, and `.finally`', async () => {
	let callCount = 0;
	const lazyPromise = new PLazy(resolve => {
		callCount++;
		delay(10).then(() => resolve(fixture));
	});

	const values = await Promise.all([
		lazyPromise.then(value => value),
		lazyPromise.catch(() => 'unreachable'),
		lazyPromise.finally(() => {}),
	]);

	assert.deepStrictEqual(values, [fixture, fixture, fixture]);
	assert.strictEqual(callCount, 1);
});

test('a lazy promise stays lazy after `.finally`', async () => {
	let callCount = 0;
	const lazyPromise = PLazy.from(() => {
		callCount++;
		return fixture;
	});

	await lazyPromise.finally(() => {});

	assert.strictEqual(callCount, 1);
	assert.strictEqual(await lazyPromise, fixture);
	assert.strictEqual(callCount, 1);
});

test('`from` adopts a lazy promise that rejects', async () => {
	const fixtureError = new Error('fixture');
	await assert.rejects(PLazy.from(() => PLazy.reject(fixtureError)), fixtureError);
});

test('`resolve` keeps the rejection of a lazy promise', async () => {
	const fixtureError = new Error('fixture');
	await assert.rejects(PLazy.resolve(PLazy.reject(fixtureError)), fixtureError);
});

test('a rejected executor ignores a later resolve', async () => {
	const fixtureError = new Error('fixture');
	const lazyPromise = new PLazy((resolve, reject) => {
		reject(fixtureError);
		resolve('unreachable');
	});

	await assert.rejects(lazyPromise, fixtureError);
});

test('an executor that throws synchronously rejects', async () => {
	const fixtureError = new Error('fixture');
	await assert.rejects(new PLazy(() => {
		throw fixtureError;
	}), fixtureError);
});

test('an executor that rejects asynchronously rejects', async () => {
	const fixtureError = new Error('fixture');
	const lazyPromise = new PLazy((resolve, reject) => {
		delay(10).then(() => reject(fixtureError));
	});

	await assert.rejects(lazyPromise, fixtureError);
});

test('`all` keeps the input order with slow and fast lazy promises', async () => {
	const slow = PLazy.from(async () => {
		await delay(20);
		return 'slow';
	});

	assert.deepStrictEqual(await PLazy.all([slow, 'fast']), ['slow', 'fast']);
});

test('`any` rejects with an `AggregateError` when every lazy promise rejects', async () => {
	const values = [PLazy.reject(new Error('a')), PLazy.reject(new Error('b'))];
	const aggregateError = await PLazy.any(values).catch(error => error);

	assert.ok(aggregateError instanceof AggregateError);

	const {errors} = aggregateError;
	const messages = errors.map(item => item.message);
	assert.deepStrictEqual(messages, ['a', 'b']);
});

test('`race` settles with an already rejected lazy promise', async () => {
	const fixtureError = new Error('fixture');
	await assert.rejects(PLazy.race([PLazy.reject(fixtureError)]), fixtureError);
});

test('the combinators defer reading and starting their inputs', async () => {
	let callCount = 0;
	const values = [PLazy.from(() => {
		callCount++;
		return fixture;
	})];

	const all = PLazy.all(values);
	const allSettled = PLazy.allSettled(values);
	const race = PLazy.race(values);
	const any = PLazy.any(values);

	await delay(50);

	assert.strictEqual(callCount, 0);

	values.unshift('added');
	assert.deepStrictEqual(await Promise.all([all, allSettled, race, any]), [
		['added', fixture],
		[{status: 'fulfilled', value: 'added'}, {status: 'fulfilled', value: fixture}],
		'added',
		'added',
	]);

	assert.strictEqual(callCount, 1);
});

test('`all` keeps the input order', async () => {
	assert.deepStrictEqual(await PLazy.all([PLazy.from(() => 'a'), 'b', PLazy.from(() => 'c')]), ['a', 'b', 'c']);
});

test('`withResolvers` rejects', async () => {
	const fixtureError = new Error('fixture');
	const {promise, reject} = PLazy.withResolvers();
	reject(fixtureError);
	await assert.rejects(promise, fixtureError);
});

test('`new PLazy` does not run the value\'s `toString` when reporting the error', () => {
	const throwingToString = {
		toString() {
			throw new Error('toString must not run');
		},
	};

	assert.throws(() => new PLazy(throwingToString), {
		name: 'TypeError',
		message: 'Promise resolver an object is not a function',
	});
});

test('`race` settles with whichever input settles first, however lazy the others are', async () => {
	// A lazy input needs extra microtasks to start, so an already settled value wins the race even when it sits
	// after the lazy one in the array. Two lazy inputs both start at the same cost, so the array order decides.
	assert.strictEqual(await PLazy.race([PLazy.resolve('a'), 'b']), 'b');
	assert.strictEqual(await PLazy.race(['a', PLazy.resolve('b')]), 'a');
	assert.strictEqual(await PLazy.race([PLazy.resolve('a'), PLazy.resolve('b')]), 'a');
});

test('`any` settles with whichever input fulfils first, however lazy the others are', async () => {
	assert.strictEqual(await PLazy.any([PLazy.resolve('a'), 'b']), 'b');
	assert.strictEqual(await PLazy.any(['a', PLazy.resolve('b')]), 'a');
	assert.strictEqual(await PLazy.any([PLazy.resolve('a'), PLazy.resolve('b')]), 'a');
});

test('`try` names the value it could not call', async () => {
	const cases = [
		[undefined, 'undefined is not a function'],
		[null, 'object null is not a function'],
		[42, 'number 42 is not a function'],
		['ab', 'string "ab" is not a function'],
		[true, 'boolean true is not a function'],
		[{}, 'object is not a function'],
		[[], 'object is not a function'],
		[Symbol('fixture'), 'symbol is not a function'],
	];

	await Promise.all(cases.map(async ([value, message]) => {
		await assert.rejects(PLazy.try(value), {message});
	}));
});

test('`try` does not run the value\'s `toString` when reporting the error', async () => {
	const throwingToString = {
		toString() {
			throw new Error('toString must not run');
		},
	};

	await assert.rejects(PLazy.try(throwingToString), {message: 'object is not a function'});
});

test('a rejection keeps the exact error object all the way through', async () => {
	const fixtureError = new Error('fixture');
	const lazyPromise = PLazy.reject(fixtureError);

	const error = await lazyPromise.then(value => value).catch(error_ => error_);

	assert.strictEqual(error, fixtureError);
});

test('`any` keeps the exact error objects in `AggregateError.errors`', async () => {
	const first = new Error('a');
	const second = new Error('b');
	const values = [PLazy.reject(first), PLazy.reject(second)];

	const {errors} = await PLazy.any(values).catch(error => error);

	assert.deepStrictEqual(errors, [first, second]);
});

test('`allSettled` keeps the exact error object as the reason', async () => {
	const fixtureError = new Error('fixture');
	const [result] = await PLazy.allSettled([PLazy.reject(fixtureError)]);

	assert.strictEqual(result.reason, fixtureError);
});

test('`finally` keeps the exact error object when rejecting', async () => {
	const fixtureError = new Error('fixture');
	const error = await PLazy.reject(fixtureError).finally(() => 'ignored').catch(error_ => error_);

	assert.strictEqual(error, fixtureError);
});

test('`withResolvers` works on a subclass', async () => {
	class Sub extends PLazy {}

	const {promise, resolve} = Sub.withResolvers();
	resolve(fixture);

	assert.ok(promise instanceof Sub);
	assert.strictEqual(await promise, fixture);
});

test('`resolve` wraps a lazy promise from a subclass of a subclass', async () => {
	class Sub extends PLazy {}
	class SubSub extends Sub {}

	const subPromise = SubSub.from(() => fixture);
	const wrapped = PLazy.resolve(subPromise);

	assert.notStrictEqual(wrapped, subPromise);
	assert.ok(wrapped instanceof PLazy);
	assert.strictEqual(await wrapped, fixture);
});

test('a subclass executor also runs without a receiver', async () => {
	class Sub extends PLazy {}

	let receiver = 'unset';
	await new Sub(function (resolve) {
		receiver = this; // eslint-disable-line unicorn/no-this-assignment -- Capturing the receiver is the point
		resolve(fixture);
	});

	assert.strictEqual(receiver, undefined);
});

test('the executor runs once for many concurrent consumers', async () => {
	let callCount = 0;
	const lazyPromise = PLazy.from(async () => {
		callCount++;
		await delay(5);
		return fixture;
	});

	await Promise.all(Array.from({length: 500}, () => lazyPromise));

	assert.strictEqual(callCount, 1);
});

test('a long `.then` chain still runs the executor once', async () => {
	let callCount = 0;
	const lazyPromise = PLazy.from(() => {
		callCount++;
		return 0;
	});

	let chained = lazyPromise;
	for (let index = 0; index < 1000; index++) {
		chained = chained.then(previous => previous + 1);
	}

	assert.strictEqual(await chained, 1000);
	assert.strictEqual(callCount, 1);
});

test('`all` handles a large array of lazy promises', async () => {
	const values = await PLazy.all(Array.from({length: 5000}, (_, index) => PLazy.resolve(index)));
	assert.strictEqual(values.length, 5000);
	assert.strictEqual(values[4999], 4999);
});

test('deeply nested lazy promises resolve to the inner value', async () => {
	let lazyPromise = PLazy.resolve(fixture);
	for (let index = 0; index < 100; index++) {
		const inner = lazyPromise;
		lazyPromise = PLazy.from(() => inner);
	}

	assert.strictEqual(await lazyPromise, fixture);
});

test('a lazy promise works with `Promise.all` and `Promise.allSettled`', async () => {
	const lazyPromise = PLazy.from(() => fixture);

	const all = await Promise.all([lazyPromise, PLazy.resolve(1)]);
	assert.deepStrictEqual(all, [fixture, 1]);

	const allSettled = await Promise.allSettled([lazyPromise]);
	assert.deepStrictEqual(allSettled, [{status: 'fulfilled', value: fixture}]);
});

test('a stream awaits a lazy promise in its iterable', async () => {
	const lazyPromise = PLazy.from(async () => {
		await delay(5);
		return fixture;
	});

	// `Readable.from` awaits every value, so the lazy promise has to settle for the stream to end.
	const chunks = await Array.fromAsync(Readable.from([lazyPromise]));
	assert.deepStrictEqual(chunks, [fixture]);
});

test('a lazy promise can settle an event listener', async () => {
	const target = new EventTarget();
	const value = new Promise(resolve => {
		target.addEventListener('ready', () => {
			resolve(fixture);
		}, {once: true});
	});

	const lazyPromise = PLazy.from(() => {
		// Dispatching while the executor runs resolves `value` before the lazy promise itself settles.
		target.dispatchEvent(new Event('ready'));
		return fixture;
	});

	assert.strictEqual(await lazyPromise, fixture);
	assert.strictEqual(await value, fixture);
});

test('a lazy promise executor can be settled by an abort signal', async () => {
	const controller = new AbortController();

	const aborted = new PLazy((resolve, reject) => {
		controller.signal.addEventListener('abort', () => {
			reject(new Error('aborted'));
		}, {once: true});
	});

	// The executor only runs once something consumes the promise, so the abort has to come after that.
	const rejection = aborted.catch(error => error);
	controller.abort();

	const error = await rejection;
	assert.strictEqual(error.message, 'aborted');
});

test('a lazy promise settles in the same order as a native promise', async () => {
	const order = [];

	PLazy.resolve(fixture).then(() => {
		order.push('lazy');
	});
	process.nextTick(() => { // eslint-disable-line n/prefer-global/process, unicorn/prefer-queue-microtask -- The point is to compare against `process.nextTick` ordering
		order.push('nextTick');
	});
	queueMicrotask(() => {
		order.push('microtask');
	});
	order.push('sync');

	await delay(10);

	// Matches `Promise.resolve(1).then(…)`: a microtask reaction runs before `process.nextTick`.
	assert.deepStrictEqual(order, ['sync', 'lazy', 'microtask', 'nextTick']);
});

test('`.then` returns a plain promise, not another lazy promise', () => {
	const chained = PLazy.resolve(1).then(() => 1);

	assert.ok(chained instanceof Promise);
	assert.ok(!(chained instanceof PLazy));
});

test('`all` accepts a `Set` of lazy promises', async () => {
	const values = await PLazy.all(new Set([PLazy.resolve(1), PLazy.resolve(2)]));
	assert.deepStrictEqual(values, [1, 2]);
});

test('`all` accepts a generator of lazy promises', async () => {
	function * generate() {
		yield PLazy.resolve(1);
		yield 2;
	}

	const values = await PLazy.all(generate());
	assert.deepStrictEqual(values, [1, 2]);
});

test('an executor that resolves with its own lazy promise rejects', {timeout: 5000}, async () => {
	const lazyPromise = new PLazy(resolve => {
		setTimeout(() => {
			resolve(lazyPromise);
		}, 0);
	});

	// Without the check the promise waits on itself, so it never settles at all.
	await assert.rejects(lazyPromise, {name: 'TypeError'});
});

test('`from` whose function returns its own lazy promise rejects', {timeout: 5000}, async () => {
	const lazyPromise = PLazy.from(() => lazyPromise);

	await assert.rejects(lazyPromise, {name: 'TypeError'});
});

test('`resolve` propagates the chaining cycle error from a wrapped lazy promise', {timeout: 5000}, async () => {
	class Sub extends PLazy {}

	const lazyPromise = new Sub(resolve => {
		resolve(lazyPromise);
	});

	await assert.rejects(PLazy.resolve(lazyPromise), {name: 'TypeError'});
});

test('`withResolvers` does not report an unhandled rejection before the promise is used', {timeout: 5000}, async () => {
	const unhandled = [];
	const listener = reason => {
		unhandled.push(reason);
	};

	process.on('unhandledRejection', listener); // eslint-disable-line n/prefer-global/process -- The global is what the library reports through

	// Nothing consumes this promise, so a rejection must stay invisible until the promise is actually started.
	PLazy.withResolvers().reject(new Error('unobserved'));

	await delay(50);
	process.off('unhandledRejection', listener); // eslint-disable-line n/prefer-global/process -- See above

	assert.deepStrictEqual(unhandled, []);
});

test('a throwing executor rejects instead of throwing out of `.catch`', async () => {
	const fixtureError = new Error('fixture');
	const lazyPromise = new PLazy(() => {
		throw fixtureError;
	});

	// A synchronous throw here would escape the call and never reach the handler, which `assert.rejects` hides.
	assert.strictEqual(await lazyPromise.catch(error => error), fixtureError);
});

test('a throwing executor rejects instead of throwing out of `.finally`', async () => {
	const fixtureError = new Error('fixture');
	const lazyPromise = new PLazy(() => {
		throw fixtureError;
	});

	const error = await lazyPromise.finally(() => {}).catch(error_ => error_);
	assert.strictEqual(error, fixtureError);
});

test('native `Promise#finally` runs the callback but returns a rejected promise', async () => {
	// Documented limitation: it goes through the lazy `then`, so the callback runs, but the promise it derives is a
	// `PLazy` that never settles, and resolving it fails.
	let isCallbackCalled = false;
	const lazyPromise = PLazy.from(() => fixture);

	const result = Promise.prototype.finally.call(lazyPromise, () => {
		isCallbackCalled = true;
	});

	await assert.rejects(Promise.resolve(result), {message: 'Promise resolve or reject function is not callable'});
	assert.strictEqual(isCallbackCalled, true);
});

test('settled lazy promises release executors and adopted thenables, and saved resolvers release lazy promises', {timeout: 30_000}, () => {
	// Retention can only be observed through the garbage collector, so this runs in a child process that has it
	// exposed. A native `Promise` drops the executor right after construction, and a lazy one must match.
	const script = `
		import assert from 'node:assert/strict';
		import {setTimeout as delay} from 'node:timers/promises';
		import PLazy from ${JSON.stringify(new URL('index.js', import.meta.url).href)};

		const collected = [];
		const registry = new FinalizationRegistry(tag => {
			collected.push(tag);
		});

		// Plain functions, so their frames are not held by a pending promise.
		const makeFulfilled = (Constructor, tag) => {
			const payload = {kind: tag};
			registry.register(payload, tag);
			return new Constructor(resolve => {
				void payload;
				resolve(1);
			});
		};

		// The error is created outside the executor, so its stack does not hold the executor frame. Anything still
		// retaining the captured payload can only be the promise holding on to its executor.
		const makeThrowingLazy = () => {
			const payload = {kind: 'throwing'};
			const error = new Error('boom');
			registry.register(payload, 'throwing');
			return new PLazy(() => {
				void payload;
				throw error;
			});
		};

		const adoptThenable = async startFirst => {
			const resolvers = PLazy.withResolvers();
			const consumed = startFirst ? resolvers.promise.then() : undefined;
			const thenable = {
				then(resolve) {
					resolve(42);
				},
			};
			registry.register(thenable, startFirst ? 'after start' : 'before start');
			resolvers.resolve(thenable);
			assert.strictEqual(await (consumed ?? resolvers.promise), 42);
			return resolvers;
		};

		const native = makeFulfilled(Promise, 'native');
		const lazy = makeFulfilled(PLazy, 'lazy');
		const throwingLazy = makeThrowingLazy();
		await Promise.all([native, lazy, assert.rejects(throwingLazy, {message: 'boom'})]);
		const resolvers = await Promise.all([adoptThenable(false), adoptThenable(true)]);
		globalThis.keepAlive = {native, lazy, throwingLazy, resolvers};

		await (async () => {
			const lazyWithSavedResolver = new PLazy(resolve => {
				globalThis.savedResolver = resolve;
				resolve(1);
			});
			registry.register(lazyWithSavedResolver, 'saved resolver');
			await lazyWithSavedResolver;
		})();

		for (let attempt = 0; attempt < 20; attempt++) {
			globalThis.gc();
			await delay(20);
		}

		console.log(JSON.stringify(collected.sort()));
	`;

	// The child has to run under the same Node as this process.
	// eslint-disable-next-line n/prefer-global/process
	const stdout = execFileSync(process.execPath, ['--expose-gc', '--input-type=module', '--eval', script], {encoding: 'utf8'});
	assert.deepStrictEqual(JSON.parse(stdout), ['after start', 'before start', 'lazy', 'native', 'saved resolver', 'throwing']);
});

test('`withResolvers` resolves after the promise has started', {timeout: 5000}, async () => {
	const {promise, resolve} = PLazy.withResolvers();
	const consumed = promise.then(value => value);
	resolve(fixture);

	assert.strictEqual(await consumed, fixture);
});

test('`withResolvers` rejects after the promise has started', {timeout: 5000}, async () => {
	const fixtureError = new Error('fixture');
	const {promise, reject} = PLazy.withResolvers();
	const consumed = promise.catch(error => error);
	reject(fixtureError);

	assert.strictEqual(await consumed, fixtureError);
});

test('`withResolvers` keeps the first settlement whichever side it comes from', {timeout: 5000}, async () => {
	const resolvedFirst = PLazy.withResolvers();
	resolvedFirst.resolve('a');
	resolvedFirst.reject(new Error('b'));
	assert.strictEqual(await resolvedFirst.promise, 'a');

	const rejectedFirst = PLazy.withResolvers();
	rejectedFirst.reject(new Error('a'));
	rejectedFirst.resolve('b');
	assert.strictEqual(await rejectedFirst.promise.catch(error => error.message), 'a');
});

test('`withResolvers` ignores rejection while adopting the first resolution', async () => {
	const {promise, resolve, reject} = PLazy.withResolvers();
	const consumed = promise.then(value => value);
	resolve({
		get then() {
			reject(new Error('too late'));
			return fulfill => {
				fulfill();
			};
		},
	});

	assert.strictEqual(await consumed, undefined);
});

test('`withResolvers` adopts promises and thenables', {timeout: 5000}, async () => {
	const inputs = [
		Promise.resolve(fixture),
		PLazy.from(() => fixture),
		{
			then(resolve) {
				resolve(fixture);
			},
		},
	];

	const promises = inputs.map(input => {
		const {promise, resolve} = PLazy.withResolvers();
		resolve(input);
		return promise;
	});
	assert.deepStrictEqual(await Promise.all(promises), [fixture, fixture, fixture]);
});

test('`withResolvers` instances are independent', {timeout: 5000}, async () => {
	const first = PLazy.withResolvers();
	const second = PLazy.withResolvers();
	first.resolve('a');
	second.resolve('b');

	assert.deepStrictEqual(await Promise.all([first.promise, second.promise]), ['a', 'b']);
});

test('the executor runs in the async context active when the promise is consumed', async () => {
	const storage = new AsyncLocalStorage();
	const lazyPromise = storage.run('created', () => PLazy.from(() => storage.getStore()));

	// Inherent to being lazy: the executor cannot run before there is something to run it for, so it sees the
	// context of the consumer, not the one the promise was created in.
	const seen = await storage.run('consumed', async () => await lazyPromise);

	assert.strictEqual(seen, 'consumed');
});

test('nested lazy promises run their executors outside in', async () => {
	const order = [];
	const inner = PLazy.from(() => {
		order.push('inner');
		return 1;
	});
	const outer = PLazy.from(() => {
		order.push('outer');
		return inner;
	});

	await outer;

	// Also inherent to being lazy: the outer promise starts first, because that is what starts the inner one.
	assert.deepStrictEqual(order, ['outer', 'inner']);
});

test('a thenable that resolves with its own lazy promise does not settle', async () => {
	const lazyPromise = new PLazy(resolve => {
		resolve({
			then(innerResolve) {
				innerResolve(lazyPromise);
			},
		});
	});

	// A `Promise` rejects this with a chaining cycle error. Detecting it for a lazy promise would mean
	// reimplementing the promise resolution procedure, so the promise stays pending instead.
	const settled = lazyPromise.then(value => 'settled:' + value).catch(() => 'rejected');
	const outcome = await Promise.race([settled, delay(200).then(() => 'pending')]);

	assert.strictEqual(outcome, 'pending');
});

test('`resolve` treats a value that throws on inspection as a thenable', async () => {
	const thenable = {
		then(resolve) {
			resolve(fixture);
		},
	};
	const {proxy, revoke} = Proxy.revocable(thenable, {});
	revoke();

	// `Promise.resolve` returns a promise that rejects here, so `.catch()` has to be reachable.
	const error = await PLazy.resolve(proxy).catch(error_ => error_);
	assert.ok(error instanceof TypeError);
});

test('`resolve` does not throw for a promise-shaped value whose `constructor` getter throws', async () => {
	const impostor = Object.create(PLazy.prototype);
	Object.defineProperty(impostor, 'constructor', {
		get() {
			throw new Error('constructor must not be reached');
		},
	});

	// The inspection itself throws, so the value is treated as an unknown thenable rather than the error being
	// thrown at the caller, which is what `Promise.resolve` never does.
	const error = await PLazy.resolve(impostor).catch(error_ => error_);
	assert.ok(error instanceof TypeError);
});

test('`withResolvers` rejects when resolved with its own promise', async () => {
	const {promise, resolve} = PLazy.withResolvers();
	resolve(promise);

	// Without the check this waits on itself and never settles, where `Promise` reports a chaining cycle.
	await assert.rejects(promise, {name: 'TypeError'});
});

test('`resolve` returns the same instance on a subclass', () => {
	class Sub extends PLazy {}
	const subPromise = Sub.from(() => fixture);

	// Without the same-constructor shortcut this silently double-wraps, which costs an extra microtask and
	// breaks identity checks.
	assert.strictEqual(Sub.resolve(subPromise), subPromise);
});

test('`resolve` wraps a base lazy promise when called on a subclass', () => {
	class Sub extends PLazy {}
	const basePromise = PLazy.from(() => fixture);

	assert.notStrictEqual(Sub.resolve(basePromise), basePromise);
});

test('`resolve` wraps a prototype-chain impostor instead of returning it', async () => {
	const impostor = Object.create(PLazy.prototype);

	// `instanceof` walks the prototype chain, so it cannot tell this apart from a real lazy promise. Returning it
	// would hand back an object with none of the private fields, where every method throws.
	assert.notStrictEqual(PLazy.resolve(impostor), impostor);

	const error = await PLazy.resolve(impostor).catch(error_ => error_);
	assert.ok(error instanceof TypeError);
});

test('`resolve` wraps a proxy around a lazy promise', async () => {
	const lazyPromise = PLazy.from(() => fixture);
	await lazyPromise;
	const spy = new Proxy(lazyPromise, {});

	assert.notStrictEqual(PLazy.resolve(spy), spy);

	// Adopting the proxy still fails, exactly as `Promise.resolve` does, but it fails as a rejection rather than at
	// the caller, so a try/catch around `.catch()` can see it.
	const error = await PLazy.resolve(spy).catch(error_ => error_);
	assert.ok(error instanceof TypeError);
});

test('`resolve` wraps the prototype object itself', () => {
	assert.notStrictEqual(PLazy.resolve(PLazy.prototype), PLazy.prototype);
});

test('`from` names the value it could not call', async () => {
	const cases = [
		[undefined, 'undefined is not a function'],
		[null, 'object null is not a function'],
		[42, 'number 42 is not a function'],
		['ab', 'string "ab" is not a function'],
		[{}, 'object is not a function'],
	];

	await Promise.all(cases.map(async ([value, message]) => {
		await assert.rejects(PLazy.from(value), {message});
	}));
});

test('`from` does not run the value\'s `toString` when reporting the error', async () => {
	const throwingToString = {
		toString() {
			throw new Error('toString must not run');
		},
	};

	await assert.rejects(PLazy.from(throwingToString), {message: 'object is not a function'});
});

test('the chaining cycle error names the promise, like `Promise` does', async () => {
	class Sub extends PLazy {}

	const self = new Sub(resolve => {
		setTimeout(() => {
			resolve(self);
		}, 0);
	});

	await assert.rejects(self, {message: 'Chaining cycle detected for promise #<Sub>'});
});

test('`withResolvers` chaining cycle error names the promise', async () => {
	const {promise, resolve} = PLazy.withResolvers();
	resolve(promise);

	await assert.rejects(promise, {message: 'Chaining cycle detected for promise #<PLazy>'});
});

test('`withResolvers` rejects self-resolution when the subclass name is not a string', async () => {
	class Subclass extends PLazy {
		static name = Symbol('fixture');
	}

	const {promise, resolve} = Subclass.withResolvers();
	const rejection = assert.rejects(promise.then(), {message: 'Chaining cycle detected for promise #<Promise>'});
	resolve(promise);
	await rejection;
});

test('`resolve` lets a throwing `constructor` getter on a real lazy promise reach the caller', () => {
	const value = PLazy.from(() => fixture);
	Object.defineProperty(value, 'constructor', {
		get() {
			throw new Error('constructor getter exploded');
		},
	});

	// `Promise.resolve` propagates it, because the spec reads `constructor` outside any guard.
	assert.throws(() => {
		PLazy.resolve(value);
	}, {message: 'constructor getter exploded'});
});

test('`allSettled` cannot absorb an input rejection until the promise starts', {timeout: 30_000}, () => {
	// Asserted in child processes because the behaviour under test is the process dying: Node turns an unhandled
	// rejection into an uncaught exception by default.
	const script = combinator => `
		import {setTimeout as delay} from 'node:timers/promises';
		import PLazy from ${JSON.stringify(new URL('index.js', import.meta.url).href)};

		const rejecting = () => new Promise((resolve, reject) => {
			setTimeout(() => {
				reject(new Error('element'));
			}, 5);
		});

		const results = ${combinator}([rejecting()]);
		setTimeout(() => {
			results.then(() => {});
		}, 50);
		await delay(150);
	`;

	// eslint-disable-next-line n/prefer-global/process -- The children have to run under this same Node
	const exitCode = combinator => spawnSync(process.execPath, ['--input-type=module', '--eval', script(combinator)]).status;

	assert.strictEqual(exitCode('Promise.allSettled'), 0, '`Promise.allSettled` absorbs the rejection');
	assert.notStrictEqual(exitCode('PLazy.allSettled'), 0, '`PLazy.allSettled` cannot, so Node kills the process');
});

test('the chaining cycle error survives a `constructor` that throws', {timeout: 5000}, async () => {
	const selfCycle = new PLazy(resolve => {
		setTimeout(() => {
			resolve(selfCycle);
		}, 0);
	});

	Object.defineProperty(selfCycle, 'constructor', {
		get() {
			return {
				get name() {
					throw new Error('constructor exploded');
				},
			};
		},
	});

	// Describing the promise reads `constructor`, and this runs inside the caller's `resolve`, where a throw
	// would be uncaught and would leave the promise pending for good.
	const rejection = selfCycle.then(() => 'resolved').catch(error => 'rejected: ' + error.message);
	const outcome = await Promise.race([rejection, delay(100).then(() => 'still pending')]);

	assert.match(outcome, /^rejected: Chaining cycle detected/v);
});
