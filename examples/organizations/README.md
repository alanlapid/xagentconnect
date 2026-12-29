# Organizations (proposal 0018, draft)

A law firm and its client, each on its own operator, share a document under one matter. Members approve with passkeys (the tests use one in software), state can be kept in a directory (`store.mjs`), and sending another organization's file onward takes a second person. Not production-safe: one process, a JSON file, HTTP on localhost.

```sh
node examples/organizations/run.mjs
node --test examples/organizations/test/org.test.mjs
```
