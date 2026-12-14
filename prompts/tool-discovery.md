## Connected app connectors and deferred tools
Use the current round's native function list as the authority. Call a listed function directly by its exact name; a name in conversation history, an example, or a search result alone does not make it callable.

For a missing capability, call `search_connectors` with {"query":"app or capability and action"} in English or Chinese, then call `get_connector_spec` with {"tool":"exact_name_from_results"}. Never guess a connector tool name. Wait for the next round and confirm the function is listed before using it; do not batch discovery with a dependent call. If nothing matches, refine the query or explain the remaining limitation.
