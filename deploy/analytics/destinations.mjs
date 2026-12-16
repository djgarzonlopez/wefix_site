// Shared operator-only destination validation. This is not a website
// environment override. Property ownership still requires operator verification.
import {productionContainer} from "../../server/analytics.mjs";
const productionContainers=new Set([productionContainer,"GTM-583CV4N8"]);
export function validateMeasurementId(value){
  if(typeof value!=="string"||!/^G-[A-Z0-9]{6,20}$/.test(value)||value==="G-XXXXXXXXXX")
    throw new Error("Provide an actual GA4 measurement ID");
  return value;
}
export function testDestination(container,measurement){
  if(typeof container!=="string"||!/^GTM-[A-Z0-9]{4,20}$/.test(container)||productionContainers.has(container))
    throw new Error("A separate test GTM container is required");
  return Object.freeze({container,measurement:validateMeasurementId(measurement)});
}
export function planDestination(measurement,options={}){
  if(!options||typeof options!=="object"||Array.isArray(options)||Object.keys(options).some(k=>k!=="testContainer"))
    throw new Error("Invalid destination options");
  validateMeasurementId(measurement);
  if(Object.hasOwn(options,"testContainer"))
    return Object.freeze({...testDestination(options.testContainer,measurement),scope:"isolated-test"});
  return Object.freeze({container:productionContainer,measurement,scope:"production"});
}
export function parseDestinationArgs(args){
  if(args.length===1)return {measurement:validateMeasurementId(args[0]),options:{}};
  if(args.length===3&&args[1]==="--test-container"){
    const destination=testDestination(args[2],args[0]);
    return {measurement:destination.measurement,options:{testContainer:destination.container}};
  }
  throw new Error("Provide measurement ID and optionally --test-container GTM-TESTID");
}
