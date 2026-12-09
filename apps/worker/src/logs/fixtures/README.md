# Failure excerpts

- Jest excerpt from a failing assertion captured in the [Jest issue tracker](https://github.com/jestjs/jest/issues/14642).
- Docker build excerpt from a [BuildKit issue report](https://github.com/moby/buildkit/issues/4327).
- TypeScript excerpt captured with `tsc --noEmit --pretty false sample.ts` on a string assigned to a number.
- pytest excerpt captured with `pytest --color=no -q --no-header test_count.py` on a failing assertion.
- npm excerpt captured with `npm --offline install ./missing-package`. The temporary directory was normalized and the debug log path was omitted.
