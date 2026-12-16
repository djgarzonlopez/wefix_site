import {readFile,stat} from "node:fs/promises";
import {reviewExport} from "./review-gtm-export.mjs";
try{
  if(process.argv.length!==4)throw new Error("usage");
  const [file,id]=process.argv.slice(2);
  if((await stat(file)).size>2*1024*1024)throw new Error("size");
  const input=JSON.parse(await readFile(file,"utf8"));
  const source=await readFile(new URL("./consent-template.js",import.meta.url),"utf8");
  const report=reviewExport(input,id,source);
  process.stdout.write(JSON.stringify(report,null,2)+"\n");
  if(report.findings.length)process.exitCode=1;
}catch{
  // Export files may contain account metadata or unreviewed parameters.
  // Never print raw input, parser exceptions, file names or credentials.
  process.stderr.write("Unable to review. Usage: node deploy/analytics/audit-gtm-workspace.mjs EXPORT.json G-REALMEASUREMENTID (complete version-2 export, max 2 MiB).\n");
  process.exitCode=1;
}
