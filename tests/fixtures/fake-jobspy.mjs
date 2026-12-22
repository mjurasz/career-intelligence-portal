// Stands in for scripts/jobspy/linkedin_search.py: answers by the first search phrase.
let input = "";
for await (const chunk of process.stdin) input += chunk;
const { searches } = JSON.parse(input);
const mode = searches[0].query;
if (mode === "missing") {
  console.error("Traceback (most recent call last):\nModuleNotFoundError: No module named 'jobspy'");
  process.exit(1);
}
if (mode === "garbage") console.log("not json");
else console.log(JSON.stringify({ jobs: [], found: 0, skippedKnown: 0, error: null, blocked: false, warnings: [`secret visible: ${"ANTHROPIC_API_KEY" in process.env}`, "zażółć"] }));
