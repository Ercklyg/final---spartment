import { readFile, readdir, mkdir, copyFile, writeFile } from 'node:fs/promises';
import { resolve, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { protectedProjectRefs, productionBackend, productionFrontend } from '../config/staging.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const execute=promisify(execFile);
const snapshotEnd='202609140003';
export function stagingSettings({frontendUrl,backendUrl,projectRef,draft=false}) {
  const url=value=>{const parsed=new URL(value);if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash||parsed.pathname!=='/')throw new Error('Use an HTTPS origin without credentials or a path.');return parsed.origin;};
  const frontend=url(frontendUrl),backend=url(backendUrl);
  if(frontend===productionFrontend||backend===productionBackend)throw new Error('Staging must not use a production URL.');
  if(!draft&&(!/^[a-z]{20}$/.test(projectRef||'')||protectedProjectRefs.includes(projectRef)))throw new Error('Use a dedicated staging project reference.');
  if(projectRef&&protectedProjectRefs.includes(projectRef))throw new Error('Existing production and warehouse projects are protected.');
  return {frontendUrl:frontend,backendUrl:backend,projectRef:projectRef||'REPLACE_WITH_STAGING_PROJECT_REF',draft};
}

export function stagingVercel(original,settings) {
  const config=structuredClone(original);
  config.rewrites=config.rewrites.map(rule=>rule.source==='/api/:path*'?{...rule,destination:settings.backendUrl+'/api/:path*'}:rule);
  for(const entry of config.headers||[])if(entry.source==='/(.*)')entry.headers.push({key:'X-Robots-Tag',value:'noindex, nofollow, noarchive'});
  return config;
}

export async function prepareStaging(input) {
  const settings=stagingSettings(input);
  const output=resolve(root,'tmp','spartment-staging-'+Date.now());
  if(!output.startsWith(root+sep))throw new Error('Staging output must remain inside the workspace.');
  const source=resolve(output,'source');await mkdir(source,{recursive:true});
  const {stdout}=await execute('git',['ls-files','-z','--cached','--others','--exclude-standard','Backend','Frontend'],{cwd:root,maxBuffer:8_000_000});
  const paths=[...new Set(stdout.split('\0').filter(Boolean))];
  const hashes={};
  for(const path of paths) {
    // Git ignore is the first boundary; this explicit filter also protects a
    // credential file accidentally added to Git.
    if(/(^|\/)\.env(\.|$)/.test(path)&&!path.endsWith('/.env.example'))continue;
    if(/(^|\/)(node_modules|\.temp|\.vercel|test-results|playwright-report)(\/|$)/.test(path))continue;
    const target=resolve(source,path);
    if(!target.startsWith(source+sep))throw new Error('Invalid source path.');
    await mkdir(dirname(target),{recursive:true});await copyFile(resolve(root,path),target);
    hashes[path]=createHash('sha256').update(await readFile(target)).digest('hex');
  }
  await copyFile(resolve(root,'.gitignore'),resolve(source,'.gitignore'));
  const vercel=stagingVercel(JSON.parse(await readFile(resolve(root,'Frontend/vercel.json'),'utf8')),settings);
  await writeFile(resolve(source,'Frontend/vercel.json'),JSON.stringify(vercel,null,2)+'\n');
  const authFile=resolve(source,'Backend/supabase/config.toml');
  const auth=(await readFile(authFile,'utf8')).replace(/^site_url\s*=.*$/m,`site_url = "${settings.frontendUrl}"`)
    .replace(/^additional_redirect_urls\s*=.*$/m,`additional_redirect_urls = ["${settings.frontendUrl}/reset-password"]`)
    // Free hosted projects using the default provider reject custom mail templates.
    .replace(/\r?\n\[auth\.email\.template\.recovery\][\s\S]*?(?=\r?\n\[|$)/,'');
  await writeFile(authFile,auth);
  const indexFile=resolve(source,'Frontend/index.html');
  const badge='<aside aria-label="Staging environment" style="position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:99999;pointer-events:none;padding:2px 12px;background:#fef3c7;color:#78350f;font:12px sans-serif;white-space:nowrap">STAGING - SYNTHETIC TEST DATA</aside>';
  const index=(await readFile(indexFile,'utf8')).replace('<head>','<head>\n    <meta name="robots" content="noindex,nofollow,noarchive" />').replace('<body>','<body>\n    '+badge);
  await writeFile(indexFile,index);
  await writeFile(resolve(source,'Frontend/public/robots.txt'),'User-agent: *\nDisallow: /\n');
  const env={NODE_ENV:'production',APP_ENV:'staging',STAGING_PROJECT_REF:settings.projectRef,
    HOST:'0.0.0.0',SUPABASE_URL:`https://${settings.projectRef}.supabase.co`,
    SUPABASE_ANON_KEY:'SET_FROM_STAGING_PROJECT',FRONTEND_ORIGIN:settings.frontendUrl,
    PASSWORD_RESET_URL:settings.frontendUrl+'/reset-password',COOKIE_SECURE:'true',IDLE_TIMEOUT_MINUTES:'15',
    RECOVERY_STORAGE_ENABLED:'true',RECOVERY_STORAGE_SECRET:'GENERATE_NEW_STAGING_SECRET',RECOVERY_ENCRYPTION_KEY:'GENERATE_NEW_STAGING_KEY',
    AI_RECOMMENDATIONS_ENABLED:'false'};
  await writeFile(resolve(output,'backend-environment.template.json'),JSON.stringify(env,null,2)+'\n');
  await writeFile(resolve(output,'edge-secrets.template.json'),JSON.stringify({SPARTMENT_SERVICE_KEY:'SET_FROM_STAGING_PROJECT_ONLY',RECOVERY_STORAGE_SECRET:'MATCH_NEW_STAGING_BACKEND_SECRET'},null,2)+'\n');
  const migrations=(await readdir(resolve(root,'Backend/supabase/migrations'))).filter(name=>/^\d{12}_.+\.sql$/.test(name)).sort();
  const included=migrations.filter(name=>name.slice(0,12)>snapshotEnd);
  const initial=migrations.filter(name=>name.slice(0,12)<=snapshotEnd).map(name=>name.slice(0,12));
  const sql=['-- FRESH ISOLATED SUPABASE PROJECT ONLY. No operational data is copied.',
    `do $$begin if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('profiles','rooms','leases','bills','payments')) then raise exception 'Refusing bootstrap: application tables already exist'; end if; end$$;`,
    await readFile(resolve(root,'Backend/supabase/schema.sql'),'utf8')];
  await writeFile(resolve(output,'baseline-bootstrap.sql'),sql.join('\n'));
  for(const name of included)sql.push(`\n-- Migration ${name}\n`,await readFile(resolve(root,'Backend/supabase/migrations',name),'utf8'));
  await writeFile(resolve(output,'fresh-staging-bootstrap.sql'),sql.join('\n'));
  const blueprint={services:[{type:'web',name:'spartment-revisions-staging',runtime:'node',plan:'free',branch:'staging/system-revisions',rootDir:'Backend',buildCommand:'npm ci --omit=dev',startCommand:'npm start',healthCheckPath:'/health',autoDeploy:false,
    envVars:Object.entries(env).map(([key,value])=>/^(SUPABASE_ANON_KEY|RECOVERY_STORAGE_SECRET|RECOVERY_ENCRYPTION_KEY)$/.test(key)?{key,sync:false}:{key,value})}]};
  await writeFile(resolve(output,'render.staging.json'),JSON.stringify(blueprint,null,2)+'\n');
  const stagingHashes={};
  for(const path of [...Object.keys(hashes),'Frontend/public/robots.txt'])stagingHashes[path]=createHash('sha256').update(await readFile(resolve(source,path))).digest('hex');
  const manifest={preparedAt:new Date().toISOString(),status:'prepared-not-deployed',freePlanVerified:false,settings,
    baselineSnapshot:'schema.sql',snapshotMigrations:initial,subsequentMigrations:included,
    sourceDirectory:relative(root,source),inputSourceHashes:hashes,stagingSourceHashes:stagingHashes,
    applicationMethod:'Apply baseline-bootstrap.sql to empty staging; repair the snapshot migration versions; then apply subsequent migrations in order. The combined SQL is for isolated full-chain validation.',
    blockedPrerequisites:['Verify Free plan and free project quota','Authenticate Render and Vercel','Use actual assigned staging origins/project reference','Set new staging-only credentials'],
    retainForReview:true,productionResourcesModified:false};
  await writeFile(resolve(output,'deployment-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  return {output,source,migrations:included.length,manifest};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2);const value=key=>args[args.indexOf(key)+1];
  const result=await prepareStaging({draft:args.includes('--draft'),frontendUrl:value('--frontend-url'),backendUrl:value('--backend-url'),projectRef:args.includes('--project-ref')?value('--project-ref'):undefined});
  console.log(JSON.stringify({output:result.output,status:result.manifest.status,subsequentMigrations:result.migrations}));
}
