# p-lazy

> Create a lazy promise that defers execution until it's awaited or when `.then()`, or `.catch()`, or `.finally()` is called

Useful if you're doing some heavy operations and would like to only do it when the promise is actually used.

## Install

```sh
npm install p-lazy
```

## Usage

```js
import PLazy from 'p-lazy';

const lazyPromise = new PLazy(resolve => {
	someHeavyOperation(resolve);
});

// `someHeavyOperation` is not yet called

await doSomethingFun;

// `someHeavyOperation` is called
console.log(await lazyPromise);
```

## API

> [!NOTE]
> A lazy promise that you never await or use through `.then()`, `.catch()`, or `.finally()` never runs its executor. Its own rejection stays unreported until it starts.

> [!CAUTION]
> If a native promise rejects before the lazy promise starts observing it, Node.js can report an unhandled rejection and exit. This applies to inputs to `PLazy.resolve()`, `PLazy.all()`, `PLazy.allSettled()`, `PLazy.race()`, and `PLazy.any()`, and to values passed to the `resolve` callback from `PLazy.withResolvers()`. Consume the lazy promise promptly or handle the input rejection separately.

### new PLazy(executor)

Same as the [`Promise` constructor](https://developer.mozilla.org/en/docs/Web/JavaScript/Reference/Global_Objects/Promise). `PLazy` is a subclass of `Promise`.

The executor runs on the first `await`, `.then()`, `.catch()`, or `.finally()`, and only once.

> [!NOTE]
> `then()`, `catch()`, and `finally()` return plain promises and ignore arguments that are not functions. When called on a subclass, the static methods create instances of that subclass at runtime. TypeScript types these instances as `PLazy`.
>
> You can call `from()`, `resolve()`, and `reject()` as standalone functions.
>
> Await a lazy promise or call its own methods. `Promise.prototype.then.call(lazyPromise, …)` throws, and `Promise.prototype.finally.call(lazyPromise, …)` returns a rejected promise. Both try to create a `PLazy` whose executor never runs.

#### Differences from `Promise`

- The executor uses the async context active when the promise starts, including the current [`AsyncLocalStorage`](https://nodejs.org/api/async_context.html) store.
- Nested lazy promises run their executors outside in.
- Direct self-resolution rejects with a chaining cycle error. If a thenable resolves to the lazy promise waiting for it, that promise stays pending.
- `util.inspect()` and debuggers show `PLazy [Promise] { undefined }` even after settlement. Use `await` to get the result.
- Passing a non-function executor throws immediately. The error describes objects as `an object` without calling `toString()`.
- `all()`, `allSettled()`, `race()`, and `any()` read inputs when the result starts, so earlier changes to an array or `Set` affect the result. They use native `Promise.resolve()` for each input, including on subclasses.
- Lazy inputs take extra microtasks to start. In `race()`, a plain value or an already settled native promise beats an unstarted lazy input. In `any()`, only fulfillments can win. Iterable order breaks ties between lazy inputs. The same rules apply to native `Promise.race()` and `Promise.any()`. Timing can also affect which rejection `all()` returns.

### PLazy.from(function_)

Create a `PLazy` promise from a function that returns a value or a promise.

### PLazy.resolve(value)

Create a `PLazy` promise that is resolved with the given `value`, or the promise passed as `value`.

If `value` is omitted, the promise resolves with `undefined`.

If `value` is already a promise of the same constructor, it is returned as is. A promise from a subclass is wrapped, the same as `Promise.resolve()` does.

### PLazy.reject(reason)

Create a `PLazy` promise that is rejected with the given `reason`.

### PLazy.all(values)

Same as [`Promise.all()`](https://developer.mozilla.org/en/docs/Web/JavaScript/Reference/Global_Objects/Promise/all), but returns a `PLazy` promise.

### PLazy.allSettled(values)

Same as [`Promise.allSettled()`](https://developer.mozilla.org/en/docs/Web/JavaScript/Reference/Global_Objects/Promise/allSettled), but returns a `PLazy` promise.

### PLazy.race(values)

Same as [`Promise.race()`](https://developer.mozilla.org/en/docs/Web/JavaScript/Reference/Global_Objects/Promise/race), but returns a `PLazy` promise.

### PLazy.any(values)

Same as [`Promise.any()`](https://developer.mozilla.org/en/docs/Web/JavaScript/Reference/Global_Objects/Promise/any), but returns a `PLazy` promise.

### PLazy.try(function_, ...values)

Same as [`Promise.try()`](https://developer.mozilla.org/en/docs/Web/JavaScript/Reference/Global_Objects/Promise/try), but returns a `PLazy` promise. Extra arguments are forwarded to `function_`.

### PLazy.withResolvers()

Same as [`Promise.withResolvers()`](https://developer.mozilla.org/en/docs/Web/JavaScript/Reference/Global_Objects/Promise/withResolvers), but `promise` is a `PLazy` promise, so it is lazy and the settlement is buffered until it starts.

Resolving with the returned `promise` rejects with a chaining cycle error, as `Promise.withResolvers()` does.

## Related

- [p-cancelable](https://github.com/sindresorhus/p-cancelable) - Create a promise that can be canceled
- [p-defer](https://github.com/sindresorhus/p-defer) - Create a deferred promise
- [lazy-value](https://github.com/sindresorhus/lazy-value) - Create a lazily evaluated value
- [define-lazy-prop](https://github.com/sindresorhus/define-lazy-prop) - Define a lazily evaluated property on an object
- [More…](https://github.com/sindresorhus/promise-fun)
