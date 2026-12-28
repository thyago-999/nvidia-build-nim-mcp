// Synthetic predictions exercise real grading. These scores say nothing about NVIDIA performance.
import { createNvidiaClient, REGISTRY } from '../nvidia.mjs';
import { createEvaluation } from '../evaluation/engine.mjs';

const models = Object.keys(REGISTRY).slice(0, 2);
const responses = ['9344','9344','-2190','2190','2543','2543'];
const mock = async url => url.endsWith('/models')
  ? Response.json({data: models.map(id => ({id}))})
  : Response.json({choices:[{message:{content: responses.shift()}, finish_reason:'stop'}]});
const engine = createEvaluation(createNvidiaClient({NVIDIA_API_KEY:'demo-only'}, mock));
const { plan } = await engine.execute('evaluate_models', {models, cases:['C01','C02','C03']});
console.log('Offline • simulated responses only', plan.generations, 'mock calls');
const report = await engine.execute('evaluate_models', {
  action:'execute', plan_id:plan.plan_id, confirm:true,
  max_generations:plan.generations, max_output_tokens:plan.output_token_limit
});
const choice = await engine.execute('recommend_model', {report_id:report.report_id});
console.table(choice.summary.map(({model,correct,complete}) => ({model,correct,complete})));
console.log('Simulated choice:', choice.model, choice.reason);
