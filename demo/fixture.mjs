export function fixture({broken=false}={}) {
  const tag=broken?"div":"dialog";
  return `<!doctype html><html lang="en"><title>Focus Trail settings fixture</title>
  <style>body{font:18px system-ui;margin:15vh auto;max-width:30rem;padding:1rem;color:#17322b;background:#eef7ef}
  button{font:inherit;padding:.4rem .65rem}fieldset{margin:1rem 0}label{margin-right:1rem}:focus-visible{outline:3px solid #17644b;outline-offset:3px}
  [role=dialog]:not(dialog){position:fixed;inset:25% 30%;background:white;border:2px solid;padding:2rem}</style>
  <h1>Workspace preferences</h1>
  <button id="open">Edit name</button>
  <fieldset><legend>Notifications</legend>
    <label><input id="normal" type="radio" name="notice" checked> Normal</label>
    <label><input id="quiet" type="radio" name="notice"> Quiet</label>
  </fieldset>
  <button id="details" aria-expanded="false" aria-controls="description">About these settings</button>
  <p id="description" hidden>Changes stay on this device.</p>
  <${tag} id="dialog" role="dialog" aria-modal="true" aria-labelledby="title" ${broken?"hidden":""}>
    <h2 id="title">Edit name</h2><label>Workspace name <input id="name" autofocus></label>
    <button id="close">Done</button><button id="cancel">Cancel</button>
  </${tag}>
  <script>
    const d=document.querySelector("#dialog"), opener=document.querySelector("#open"), nameInput=document.querySelector("#name");
    const close=()=>{if("${tag}"==="dialog")d.close();else d.hidden=true;opener.focus()};
    opener.onclick=()=>{if("${tag}"==="dialog")d.showModal();else d.hidden=false;nameInput.focus()};
    document.querySelector("#close").onclick=close;
    document.querySelector("#cancel").onclick=close;
    document.addEventListener("keydown",e=>{if(e.key==="Escape" && "${tag}"!=="dialog" && !d.hidden)close()});
    if (${broken}) d.addEventListener("keydown",e=>{
      if (e.key==="Tab" && document.activeElement.id==="close") {
        e.preventDefault(); document.querySelector("#details").focus();
      }
    });
    const details=document.querySelector("#details"), content=document.querySelector("#description");
    details.onclick=()=>{content.hidden=!content.hidden;details.setAttribute("aria-expanded",String(!content.hidden))};
  </script></html>`;
}
