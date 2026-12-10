import json
from pathlib import Path

paths = [
    Path(r"d:\Projects\meeting transcript\n8n\workflows\AIWP-52-meet-transcript-to-drive.json"),
    Path(r"d:\Projects\meeting transcript\meeting transcript\n8n\workflows\AIWP-52-meet-transcript-to-drive.json"),
]

trigger_node = {
    "parameters": {
        "method": "POST",
        "url": "={{ ($vars.N8N_BASE_URL || $env.N8N_BASE_URL || $env.WEBHOOK_URL || 'http://localhost:5678/').replace(/\\/$/, '') + '/webhook/aiwp/transcript-to-website-design' }}",
        "sendHeaders": True,
        "headerParameters": {
            "parameters": [
                {"name": "Content-Type", "value": "application/json"}
            ]
        },
        "sendBody": True,
        "specifyBody": "json",
        "jsonBody": "={{ JSON.stringify({ clientEmail: $json.clientEmail, clientFolderId: $json.driveFolderId, transcriptFileId: $json.savedDriveFileId, transcriptFileName: $json.savedFileName, meetingId: $json.meetingId, projectId: $json.projectId || null, clientId: $json.clientId, generationsFolderId: $json.generationsFolderId, brandFolderId: $json.brandFolderId, logosFolderId: $json.logosFolderId, testimonialsFolderId: $json.testimonialsFolderId, imagesFolderId: $json.imagesFolderId, contentFolderId: $json.contentFolderId, appBaseUrl: $json.appBaseUrl || null }) }}",
        "options": {
            "response": {"response": {"neverError": True}},
            "timeout": 15000,
        },
    },
    "id": "trigger-aiwp-53",
    "name": "Trigger AIWP 53 Design Workflow",
    "type": "n8n-nodes-base.httpRequest",
    "typeVersion": 4.2,
    "position": [7040, -120],
    "continueOnFail": True,
    "notes": "Phase 1 handoff: start Transcript to Website Design after transcript is saved.",
}

new_success_js = r"""const ctx = $('Merge Meeting Record').item.json;
const existing = ctx.existingClient || {};
const folderIds = ctx.folderIds || {};
return [{
  json: {
    ok: true,
    clientEmail: ctx.clientEmail,
    clientId: ctx.clientId,
    meetingId: ctx.meetingId,
    projectId: ctx.projectId || null,
    driveFolderId: ctx.driveFolderId,
    transcriptsFolderId: ctx.transcriptsFolderId,
    generationsFolderId: ctx.generationsFolderId || existing.generations_folder_id || folderIds.generations_folder_id || null,
    brandFolderId: ctx.brandFolderId || existing.brand_folder_id || folderIds.brand_folder_id || null,
    logosFolderId: ctx.logosFolderId || existing.logos_folder_id || folderIds.logos_folder_id || null,
    testimonialsFolderId: ctx.testimonialsFolderId || existing.testimonials_folder_id || folderIds.testimonials_folder_id || null,
    imagesFolderId: ctx.imagesFolderId || existing.images_folder_id || folderIds.images_folder_id || null,
    contentFolderId: ctx.contentFolderId || existing.content_folder_id || folderIds.content_folder_id || null,
    savedDriveFileId: ctx.savedDriveFileId,
    savedFileName: ctx.savedFileName,
    status: ctx.meetingStatus,
    ambiguity: ctx.ambiguity,
    appBaseUrl: ($vars.APP_BASE_URL || $env.APP_BASE_URL || $env.NEXT_PUBLIC_APP_URL || ''),
    message: 'Transcript saved to client Drive folder and registered in Supabase.',
  },
}];"""

for p in paths:
    data = json.loads(p.read_text(encoding="utf-8"))
    for n in data["nodes"]:
        if n.get("name") == "Success Summary":
            n["parameters"]["jsCode"] = new_success_js
        if n.get("id") == "trigger-aiwp-53" or n.get("name") == "Trigger AIWP 53 Design Workflow":
            n["parameters"] = trigger_node["parameters"]
            n["continueOnFail"] = True
            n["notes"] = trigger_node["notes"]
    if not any(n.get("id") == "trigger-aiwp-53" for n in data["nodes"]):
        data["nodes"].append(trigger_node)
    conns = data.setdefault("connections", {})
    conns["Success Summary"] = {
        "main": [[{"node": "Trigger AIWP 53 Design Workflow", "type": "main", "index": 0}]]
    }
    if "Upsert File Record" in conns:
        conns["Upsert File Record"] = {
            "main": [[{"node": "Success Summary", "type": "main", "index": 0}]]
        }
    for n in data["nodes"]:
        if n.get("name") == "Setup Note" and n.get("type") == "n8n-nodes-base.stickyNote":
            content = n["parameters"].get("content", "")
            if "AIWP 53" not in content:
                n["parameters"]["content"] = (
                    content.rstrip()
                    + "\n5. After success, HTTP triggers AIWP 53 (transcript → website design)\n"
                )
    p.write_text(json.dumps(data, indent=2), encoding="utf-8")
    print("patched", p)
