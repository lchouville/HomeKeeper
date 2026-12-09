import{s as a}from"./index-Cv2hmDfS.js";async function d(o){const{data:s,error:e}=await a.from("household_members").select(`
      households:households(id, name)
    `).eq("profile_id",o);if(e)throw console.error("Erreur lors de la récupération des ménages:",e),e;return s?.map(r=>r.households)||[]}export{d as g};
