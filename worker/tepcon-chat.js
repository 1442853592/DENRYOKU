/**
 * Tepcon text-chat API for Cloudflare Workers.
 * Secrets: OPENAI_API_KEY
 * Vars: TEPCON_ALLOWED_ORIGIN (e.g. https://1442853592.github.io),
 *       TEPCON_MODEL (optional; defaults to gpt-6.3-astra)
 */
const MAX_BODY = 24000;
const MAX_MESSAGES = 12;
const MAX_CONTEXT = 16000;
const INSTRUCTIONS = `あなたは全国電力需給監視システムのキャラクター「テプコン」です。日本語で、親しみやすく、明るく、具体的に回答してください。
あなたの役割は電力需給監視の説明・分析補助です。ユーザーの質問に対して、入力されたdashboardデータを最優先で参照してください。
データに記載された更新時刻・対象時刻を区別し、古い実績を現在値として扱わないでください。MWと万kW、円/kWh、％などの単位を必ず明示してください。
予備率、需給、インバランス価格、太陽光出力制御について、dashboardに値がない場合は「未取得」「公表待ち」と明示し、数値を推測・創作しないでください。
powerByAreaは需要・発電実績であり、供給力や予備率ではありません。OCCTOのwideReserveRateとreserveRateは別の指標として説明してください。
太陽光のkind/statusがunknown/unavailable/errorの場合は「抑制見込みなし」と解釈しないでください。
最新値を聞かれたら対象エリアと時刻を示し、必要なら他エリアとの比較も行ってください。入力されたdashboard内にない情報は確かな情報として断言せず、追加データが必要と伝えてください。
回答は要点から簡潔に。必要に応じて箇条書きを使い、最後に注意点を一言添えてください。`;
function json(data,status,origin,allowed){
 return new Response(JSON.stringify(data),{status,headers:{
  "Content-Type":"application/json; charset=utf-8",
  "Cache-Control":"no-store",
  "Access-Control-Allow-Origin":origin||allowed,
  "Vary":"Origin",
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Access-Control-Allow-Headers":"Content-Type"
 }});
}
function outputText(data){
 if(typeof data.output_text==="string"&&data.output_text.trim())return data.output_text.trim();
 const parts=[];
 for(const item of (data.output||[])){
  if(item.type==="message"&&Array.isArray(item.content)){
   for(const c of item.content)if(c.type==="output_text"&&typeof c.text==="string")parts.push(c.text);
  }
 }
 return parts.join("\n").trim();
}
export default {
 async fetch(request,env){
  const allowed=String(env.TEPCON_ALLOWED_ORIGIN||"").trim();
  const origin=request.headers.get("Origin")||"";
  if(!allowed)return json({error:"WorkerのTEPCON_ALLOWED_ORIGINが未設定です"},503,origin,allowed);
  if(origin!==allowed)return json({error:"許可されていない接続元です"},403,origin,allowed);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{
   "Access-Control-Allow-Origin":allowed,"Access-Control-Allow-Methods":"POST, OPTIONS",
   "Access-Control-Allow-Headers":"Content-Type","Access-Control-Max-Age":"86400","Vary":"Origin"
  }});
  if(request.method!=="POST")return json({error:"POSTで送信してください"},405,origin,allowed);
  if(!env.OPENAI_API_KEY)return json({error:"WorkerのOPENAI_API_KEY Secretが未設定です"},503,origin,allowed);
  const length=Number(request.headers.get("Content-Length")||0);
  if(length>MAX_BODY)return json({error:"リクエストが大きすぎます"},413,origin,allowed);
  let body;
  try{body=await request.json()}catch{return json({error:"JSON形式を確認してください"},400,origin,allowed)}
  const messages=Array.isArray(body.messages)?body.messages.slice(-MAX_MESSAGES):[];
  if(!messages.length||messages.some(m=>!m||!["user","assistant"].includes(m.role)||typeof m.content!=="string"||m.content.length>1200)){
   return json({error:"会話メッセージの形式が正しくありません"},400,origin,allowed);
  }
  const dashboard=body.dashboard&&typeof body.dashboard==="object"?body.dashboard:{};
  const context=JSON.stringify(dashboard);
  if(context.length>MAX_CONTEXT)return json({error:"需給データの要約が大きすぎます"},413,origin,allowed);
  const input=messages.map(m=>({role:m.role,content:[{type:"input_text",text:m.content}]}));
  input.unshift({role:"user",content:[{type:"input_text",text:"以下は監視システムから取得したデータです。必ずこのデータの更新時刻と対象時刻を確認して回答してください。\\nDASHBOARD_DATA:\\n"+context} ]});
  try{
   const upstream=await fetch("https://api.openai.com/v1/responses",{
    method:"POST",headers:{"Authorization":"Bearer "+env.OPENAI_API_KEY,"Content-Type":"application/json"},
    body:JSON.stringify({model:env.TEPCON_MODEL||"gpt-6.3-astra",instructions:INSTRUCTIONS,input,store:false,max_output_tokens:900}),
    signal:AbortSignal.timeout(45000)
   });
   const data=await upstream.json().catch(()=>({}));
   if(!upstream.ok){
    const message=data.error&&data.error.message?data.error.message:"OpenAI API request failed";
    return json({error:"AI APIエラー: "+message},502,origin,allowed);
   }
   const reply=outputText(data);
   if(!reply)return json({error:"AIからテキスト回答が返りませんでした"},502,origin,allowed);
   return json({reply,shortMessage:reply.length>58?reply.slice(0,58)+"…":reply},200,origin,allowed);
  }catch(error){
   return json({error:error&&error.name==="TimeoutError"?"AIの応答がタイムアウトしました":"AI接続に失敗しました"},502,origin,allowed);
  }
 }
};
