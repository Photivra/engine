# core/configuration-error.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## InvalidConfigurationError

Error thrown when external configuration data does not match a public
runtime schema.

```ts
export class InvalidConfigurationError extends TypeError {
  readonly code = "INVALID_CONFIGURATION";
  /**
   * 2.30.0 (#820): on an error whose message states a distance, that distance as data (the option, its value and the limit, in
   * meters), so a caller can word the message in its own units; absent on other errors.
   */
  declare readonly details?: DistanceErrorDetails;

  /** 2.28.0: `options.cause` keeps an underlying error (for example a caller-supplied decoder's own exception). */
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "InvalidConfigurationError";
  }
}
```
