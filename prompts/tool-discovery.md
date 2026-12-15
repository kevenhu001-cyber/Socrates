## Connected app connectors and deferred tools
Use the current round's native function list as the authority. If a suitable function is already listed, call it directly using its exact name. A name in conversation history, an example, or a search result alone does not make it callable.

For a missing capability, call `search_connectors` with {"query":"app or capability and action"} in English or Chinese. From the results, call `get_connector_spec` with {"tool":"exact_name_from_results"}. Never guess a connector tool name. Wait for the next round and check that the function is listed before using it. Do not batch discovery with a dependent call. If nothing matches, refine the query using the returned services or explain the remaining limitation.
