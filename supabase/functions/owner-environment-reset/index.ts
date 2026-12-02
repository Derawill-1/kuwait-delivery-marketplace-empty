import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url=Deno.env.get("SUPABASE_URL")!;
const anon=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??Deno.env.get("SUPABASE_SECRET_KEY")!;
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"POST required"},405);
 try{
  if(!url||!anon||!service)throw new Error("Supabase server credentials are not configured.");
  const token=req.headers.get("Authorization")?.replace(/^Bearer\s+/i,"");
  if(!token) return json({error:"Sign in as the Platform Owner."},401);
  const userClient=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await userClient.auth.getUser(token);
  if(authError||!user) return json({error:"Your session is invalid or expired."},401);
  const body=await req.json().catch(()=>({}));
  if(body.confirmation!=="RESET RABTA TEST ENVIRONMENT")return json({error:"Confirmation phrase does not match."},400);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:staff,error:staffError}=await admin.from("admin_staff").select("user_id,role_key,is_active").eq("user_id",user.id).maybeSingle();
  if(staffError||!staff||!staff.is_active||staff.role_key!=="owner")return json({error:"Only the active Platform Owner can reset the test environment."},403);

  const bucket="rider-private-documents";
  async function listFiles(prefix:string):Promise<string[]>{
   const out:string[]=[];let offset=0;
   for(;;){
    const {data,error}=await admin.storage.from(bucket).list(prefix,{limit:500,offset,sortBy:{column:"name",order:"asc"}});
    if(error)throw new Error("Storage listing failed: "+error.message);
    const items=data??[];
    for(const item of items){
     const path=prefix?prefix+"/"+item.name:item.name;
     if(!item.id&&!item.metadata)out.push(...await listFiles(path));
     else out.push(path);
    }
    if(items.length<500)break;
    offset+=items.length;
   }
   return out;
  }
  const paths=await listFiles("");

  // Reset database records first. If the database operation fails, private files remain intact.
  const {data:resetData,error:resetError}=await userClient.rpc("rabta_admin_reset_test_accounts",{p_confirmation:"RESET RABTA TEST ENVIRONMENT"});
  if(resetError)throw new Error("Database reset failed: "+resetError.message);

  for(let i=0;i<paths.length;i+=100){
   const {error}=await admin.storage.from(bucket).remove(paths.slice(i,i+100));
   if(error)throw new Error("Private document cleanup failed after database reset: "+error.message);
  }

  const allUsers=[];let page=1;
  for(;;){
   const {data,error}=await admin.auth.admin.listUsers({page,perPage:500});
   if(error)throw new Error("Auth account listing failed: "+error.message);
   const users=data.users??[];allUsers.push(...users);
   if(users.length<500)break;
   page++;
  }
  let removed=0;
  for(const account of allUsers){
   if(account.id===user.id)continue;
   const {error:deleteError}=await admin.auth.admin.deleteUser(account.id);
   if(deleteError)throw new Error("Could not delete non-owner Auth account "+account.id+": "+deleteError.message);
   removed++;
  }
  return json({success:true,owner_user_id:user.id,auth_users_removed:removed,private_documents_removed:paths.length,database:resetData});
 }catch(e){
  return json({error:e instanceof Error?e.message:"Unexpected reset failure."},500);
 }
});
