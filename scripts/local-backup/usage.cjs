/* eslint-disable @typescript-eslint/no-require-imports -- firebase-tools is the globally installed CLI, loaded by computed path on purpose. */
// Use the existing signed-in Firebase CLI account for read-only monitoring.
const lib = process.env.APPDATA + '/npm/node_modules/firebase-tools/lib/';
const { Client } = require(lib + 'apiv2');
const auth = require(lib + 'auth');
async function main() {
  const {quotaStart} = await import('./schedule.mjs');
  const project = process.argv[2];
  const options = {project};
  auth.setActiveAccount(options, auth.selectAccount(undefined,process.cwd()));
  await require(lib+'requireAuth').requireAuth(options);
  const cli = new Client({urlPrefix:'https://monitoring.googleapis.com',apiVersion:'v3'});
  const now = new Date();
  const queryParams = new URLSearchParams({
    filter:'metric.type="firestore.googleapis.com/document/read_count"',
    'interval.startTime':quotaStart(now),'interval.endTime':now.toISOString(),
    'aggregation.alignmentPeriod':'86400s','aggregation.perSeriesAligner':'ALIGN_SUM'
  });
  const {body} = await cli.get('/projects/'+project+'/timeSeries',{queryParams});
  const points = body.timeSeries?.flatMap(s=>s.points);
  if (!points?.length || body.nextPageToken) throw Error();
  const total = points.reduce((sum,p)=>sum+Number(p.value.int64Value),0);
  if (!Number.isSafeInteger(total) || total<0) throw Error();
  console.log(total);
}
main().catch(()=>{process.exitCode=1;});
