// Mitt konto: private profile, saved cards and notification preferences.
(function(){
  "use strict";
  const api=()=>window.PokeAccount;
  const el=(tag,cls="",text="")=>{const n=document.createElement(tag);if(cls)n.className=cls;n.textContent=text;return n;};
  const btn=(text,action,cls="")=>{const b=el("button",cls,text);b.type="button";b.addEventListener("click",action);return b;};
  const label=(title,input)=>{const l=el("label","account-label",title);l.append(input);return l;};
  function resizePhoto(file){
    return new Promise((resolve,reject)=>{
      if(!file || !/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>12*1024*1024){reject(Error("Välj JPG, PNG eller WebP (högst 12 MB)."));return;}
      const url=URL.createObjectURL(file), img=new Image();
      img.onload=()=>{
        try{
          const canvas=document.createElement("canvas");canvas.width=160;canvas.height=160;
          const ctx=canvas.getContext("2d");ctx.fillStyle="#1d2330";ctx.fillRect(0,0,160,160);
          const side=Math.min(img.naturalWidth,img.naturalHeight);
          ctx.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,160,160);
          const result=canvas.toDataURL("image/jpeg",.76);
          if(result.length>60000)throw Error("Bilden är för stor.");
          resolve(result);
        }catch(e){reject(e);}finally{URL.revokeObjectURL(url);}
      };
      img.onerror=()=>{URL.revokeObjectURL(url);reject(Error("Bilden kunde inte läsas."));};img.src=url;
    });
  }
  let updateCurrent=null;
  document.addEventListener("poke-account",()=>updateCurrent?.());
  function mount(parent,user){
    const wrapper=el("div","account-sections");parent.append(wrapper);
    const status=el("p","account-sync");status.setAttribute("role","status");
    const retry=btn("Försök synka igen",()=>api().retry());
    const profileCard=el("section","account-section");
    profileCard.append(el("h3","","Profil"));
    const preview=el("div","account-avatar"), name=document.createElement("input");name.maxLength=60;name.placeholder=user.displayName||"Ditt namn";name.autocomplete="nickname";
    const file=document.createElement("input");file.type="file";file.accept="image/jpeg,image/png,image/webp";
    let avatar="", dirty=false, busy=false;const profileError=el("p","member-error");profileError.setAttribute("role","status");
    function paintAvatar(){
      preview.replaceChildren();
      if(avatar){const img=document.createElement("img");img.alt="Din profilbild";img.src=avatar;preview.append(img);}
      else preview.textContent=(name.value||user.displayName||"M").trim().slice(0,2).toUpperCase();
    }
    name.addEventListener("input",()=>{dirty=true;paintAvatar();});
    file.addEventListener("change",async()=>{
      if(!file.files[0])return;busy=true;profileError.textContent="";saveProfile.disabled=true;
      try{avatar=await resizePhoto(file.files[0]);dirty=true;paintAvatar();}
      catch(e){profileError.textContent=e.message;}finally{busy=false;file.value="";update();}
    });
    const dropPhoto=btn("Ta bort profilbild",()=>{avatar="";dirty=true;paintAvatar();});
    const saveProfile=btn("Spara profil",()=>{
      if(api().write("profile",{name:name.value,avatar})){dirty=false;update();}
    },"member-primary");
    profileCard.append(preview,label("Visningsnamn i Mitt konto",name),label("Ladda upp profilbild",file),dropPhoto,saveProfile,profileError,
      el("p","member-muted","Ditt privata profilnamn ändrar inte namnet i Google-inloggningen eller chatten."));
    const dataCard=el("section","account-section");
    dataCard.append(el("h3","","Min samling & bevakning"));
    const groups={};
    for(const [field,title] of [["owned","Min Pokémonkortsamling"],["favorites","Favoriter"],["watches","Prisbevakningar per set"]]){
      const details=el("details","account-list"), summary=el("summary","",title), list=el("div","account-items");
      details.append(summary,list);groups[field]={details,summary,list,title};dataCard.append(details);
      if(field==="owned"){
        details.append(el("p","member-muted","Lägg till kort med 📚 Äger på en annons."),btn("Visa setprogress",()=>{
          parent.closest("dialog")?.close();
          document.querySelector("#menuPanel:not([hidden]) .menu-panel-close")?.click();
          document.getElementById("collectionBtn")?.click();
        }));
      }else{
        const input=document.createElement("input");input.maxLength=field==="favorites"?300:100;input.placeholder=field==="favorites"?"Kortnamn, nummer, set":"Namn på set";
        const max=document.createElement("input");max.type="number";max.min="1";max.placeholder="Maxpris i kr (valfritt)";
        const form=el("form","account-add");form.append(input);
        if(field==="watches")form.append(max);
        const add=el("button","","Lägg till");add.type="submit";form.append(add);
        form.addEventListener("submit",e=>{
          e.preventDefault();const text=input.value.trim();if(!text)return;
          const v=api().read(field);
          v.push(field==="favorites"?{keyword:text,addedAt:Date.now()}:{set:text,maxSek:Number(max.value)>0?Number(max.value):null,addedAt:Date.now()});
          if(api().write(field,v)){input.value="";max.value="";}
        });
        details.append(form);groups[field].inputs=[input,max,add];
      }
    }
    const prefsCard=el("section","account-section");prefsCard.append(el("h3","","Personliga notiser"));
    const checks={};
    for(const [key,title] of [["favoriteMatches","Nya annonser för mina favoriter"],["priceAlarms","Prislarm under maxbud"],["newDeals","Nya fynd"],["endingSoon","Intressanta annonser nära avslut"]]){
      const input=document.createElement("input");input.type="checkbox";checks[key]=input;
      const l=el("label","account-check");l.append(input,document.createTextNode(title));prefsCard.append(l);
      input.addEventListener("change",()=>{const p=api().read("preferences");api().write("preferences",{...p,[key]:input.checked});update();});
    }
    prefsCard.append(btn("Tillåt enhetsnotiser",async()=>{
      if(!window.Notification){alert("Den här webbläsaren stöder inte systemnotiser.");return;}
      const permission=await Notification.requestPermission();
      alert(permission==="granted"?"Enhetsnotiser aktiverade.":"Ändra behörigheten i enhetens inställningar för att få systemnotiser.");
    }),el("p","member-muted","Inställningarna synkas till kontot. På webben kräver systemnotiser att appen är öppen; Androids äldre bakgrundsjobb hanterar favorit- och prislarm gemensamt."));
    const migration=el("section","account-section");
    const legacy=api().legacy(), importButton=btn("Importera tidigare data från den här enheten",()=>{
      if(confirm("Importera tidigare lokala favoriter, samling, setbevakningar och eventuell fyndinställning till ditt nuvarande konto? Befintliga kontoposter behålls.")){
        if(api().importLegacy())importButton.textContent="Importerad – se synkstatus";
      }
    });
    migration.append(el("h3","","Tidigare sparad data"),el("p","member-muted",legacy.count+" lokala poster finns kvar på den här enheten. Importera bara om de är dina."),importButton);
    if(!legacy.count&&!legacy.hasPreference)migration.hidden=true;
    wrapper.append(status,retry,profileCard,dataCard,prefsCard,migration);
    function update(){
      if(!wrapper.isConnected)return;
      const s=api().status(), valid=s.uid===user.uid&&s.ready;
      status.textContent=s.error||(!valid?"Väntar på kontosynk…":s.saving?"Synkroniserar ändringar…":"Synkroniserat till ditt konto");
      status.classList.toggle("member-error",!!s.error);retry.hidden=!(s.error&&s.pending);
      const saved=api().read("profile"), heading=parent.querySelector(".member-account-name");
      if(heading)heading.textContent=saved.name||user.displayName||user.email||"Medlem";
      if(!dirty&&!busy){name.value=saved.name||"";avatar=saved.avatar;paintAvatar();}
      for(const field of ["owned","favorites","watches"]){
        const {summary,list,title,inputs}=groups[field], data=api().read(field);
        summary.textContent=title+" ("+data.length+")";
        // Avoid stale private rows and preserve input and open/closed state.
        const items=data.map((entry,i)=>{
          const row=el("div","account-item");
          const text=field==="owned"?[entry.name||entry.key,entry.setName,entry.label].filter(Boolean).join(" · "):field==="favorites"?entry.keyword:entry.set+(entry.maxSek?" ≤ "+entry.maxSek+" kr":"");
          row.append(el("span","",text));
          const remove=btn("Ta bort",()=>{
            const cur=api().read(field), key=field==="owned"?"key":field==="favorites"?"keyword":"set";
            api().write(field,cur.filter(v=>v[key]!==entry[key]));
          });remove.disabled=!valid;row.append(remove);return row;
        });
        list.replaceChildren(...(items.length?items:[el("p","member-muted","Inga sparade poster ännu.")]));
        for(const input of inputs||[])input.disabled=!valid;
      }
      const prefs=api().read("preferences");
      for(const [k,c] of Object.entries(checks)){c.checked=prefs[k];c.disabled=!valid;}
      name.disabled=file.disabled=dropPhoto.disabled=importButton.disabled=!valid;saveProfile.disabled=!valid||busy;
    }
    updateCurrent=update;update();
  }
  window.PokeAccountUI={mount};
})();
