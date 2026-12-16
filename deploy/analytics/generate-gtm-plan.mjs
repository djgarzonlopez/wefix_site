import {buildPlan} from "./gtm-plan.mjs";
try {
  if(process.argv.length!==3)throw new Error("Usage: node deploy/analytics/generate-gtm-plan.mjs G-REALMEASUREMENTID");
  process.stdout.write(JSON.stringify(buildPlan(process.argv[2]),null,2)+"\n");
} catch(error) {
  process.stderr.write(error.message+"\n");process.exitCode=1;
}
