/** Platform-neutral orchestration. No browser notification imitation or URL actions. */
export function createNotificationBridge({supported,loadPlugin,verify,read,current}) {
  let generation=0;
  const clear=()=>{generation++;};
  async function submit(selected) {
    const epoch=generation, owner=current();
    const valid=()=>{if(epoch!==generation||!owner||current()!==owner)throw Error('Workspace changed. Select the notification again.');};
    valid();
    if(!supported())throw Error('Operating system notifications require the installed native app.');
    if(!/^[a-zA-Z0-9_-]+$/.test(selected?.id)||!Number.isInteger(selected?.revision))throw Error('Select a server notification first.');
    await verify(owner);valid();
    const plugin=await loadPlugin();valid();
    const granted=await plugin.isPermissionGranted();valid();
    if(!granted){const permission=await plugin.requestPermission();valid();if(permission!=='granted')throw Error('Notification permission was not granted.');}
    // Permission prompts can outlive a membership or session. Revalidate afterwards.
    await verify(owner);valid();
    const latest=await read(selected.id,owner);valid();
    if(latest?.id!==selected.id||latest.revision!==selected.revision)throw Error('Notification changed. Refresh and select its current revision.');
    // Content is fixed and private: server IDs, text, URLs and actions never enter the OS payload.
    plugin.sendNotification({title:'BotsTeam',body:'Your selected notification is ready to review in BotsTeam.'});
    return {status:'submitted',id:latest.id,revision:latest.revision};
  }
  return {submit,clear};
}
