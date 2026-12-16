import {buildPlan} from "./gtm-plan.mjs";
import {parseDestinationArgs} from "./destinations.mjs";
try {
  const {measurement,options}=parseDestinationArgs(process.argv.slice(2));
  process.stdout.write(JSON.stringify(buildPlan(measurement,options),null,2)+"\n");
} catch {
  process.stderr.write("Usage: node deploy/analytics/generate-gtm-plan.mjs G-REALMEASUREMENTID [--test-container GTM-TESTID]\n");
  process.exitCode=1;
}
