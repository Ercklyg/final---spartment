import { readFile } from 'node:fs/promises';
import { stagingSettings } from './prepare-staging.mjs';

export async function readStagingContext(path) {
  if(!path)throw new Error('Set STAGING_CONTEXT_FILE to the private staging context file.');
  const context=JSON.parse(await readFile(path,'utf8'));
  stagingSettings({frontendUrl:context.frontendUrl,backendUrl:context.backendUrl,projectRef:context.projectRef});
  if(context.freePlanVerified!==true)throw new Error('Verify the Free plan before creating accounts or writing test records.');
  return context;
}
export async function verifyStagingMarker(request,context) {
  const response=await request.get(context.frontendUrl+'/api/public/config',{timeout:120000});
  if(!response.ok())throw new Error('Staging frontend/API is unavailable. No test writes were attempted.');
  const marker=await response.json();
  if(marker.environment!=='staging'||marker.testProjectRef!==context.projectRef)throw new Error('Staging identity mismatch. No test writes were attempted.');
}
