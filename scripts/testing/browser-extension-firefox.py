"""Native Firefox smoke test. Uses an isolated profile and synthetic HTTP/auth only.

Run after pnpm build:extension with MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1.
No geckodriver, user profile, real account or provider configuration is used.
"""
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
import os
import pathlib
import shutil
import socket
import subprocess
import tempfile
import time
from threading import Thread

base = pathlib.Path(os.environ.get("TMPDIR", "/tmp/opencode"))
base.mkdir(parents=True, exist_ok=True)
profile = tempfile.mkdtemp(prefix="grove-firefox-", dir=base)
with socket.socket() as probe:
    probe.bind(("127.0.0.1", 0))
    port = probe.getsockname()[1]
pathlib.Path(profile, "user.js").write_text('user_pref("marionette.port", %d);\n' % port)
log = open(pathlib.Path(profile, "firefox.log"), "w")
process = subprocess.Popen([
    os.environ.get("FIREFOX_BINARY", shutil.which("firefox") or "firefox"),
    "-headless", "-no-remote", "-profile", profile, "--marionette",
], stdout=log, stderr=log)
try:
    deadline = time.monotonic() + 30
    while True:
        try:
            connection = socket.create_connection(("127.0.0.1", port), timeout=2)
            break
        except OSError:
            if time.monotonic() > deadline:
                raise RuntimeError("Firefox did not start; see " + profile)
            time.sleep(.1)
    connection.settimeout(30)
    stream = connection.makefile("rb")

    def receive():
        size = b""
        while True:
            character = stream.read(1)
            if character == b":":
                break
            if not character:
                raise RuntimeError("Firefox disconnected")
            size += character
        return json.loads(stream.read(int(size)))

    receive()
    counter = 0

    def call(name, payload=None):
        global counter
        counter += 1
        value = json.dumps([0, counter, name, payload or {}]).encode()
        connection.sendall(str(len(value)).encode() + b":" + value)
        while True:
            result = receive()
            if isinstance(result, list) and result[0] == 1 and result[1] == counter:
                if result[2]:
                    raise RuntimeError(result[2])
                return result[3]

    def script(source):
        return call("WebDriver:ExecuteScript", {"script": source, "args": []})["value"]

    def asynchronous(source):
        result = call("WebDriver:ExecuteAsyncScript", {
            "script": "const done=arguments[arguments.length-1]; (async()=>{" + source +
            "})().then(done,e=>done({error:e.message}));", "args": [],
        })["value"]
        assert not isinstance(result, dict) or "error" not in result, result
        return result

    def wait_for(expression):
        end = time.monotonic() + 10
        while True:
            value = script("return " + expression + ";")
            if value:
                return value
            if time.monotonic() > end:
                raise RuntimeError("Timed out: " + expression + "; UI=" + str(script('return {notice:document.getElementById("notice")?.textContent,current:document.querySelector("[aria-current=page]")?.textContent,workspace:document.getElementById("workspace")?.hidden,search:document.querySelector("[data-nav=search]")?.disabled};')))
            time.sleep(.1)

    def click_current(expression):
        # Firefox can reject an element while serializing its WebDriver handle
        # if the review finishes updating. Re-locate only that stale target;
        # retain a real native click and the existing bounded wait.
        end = time.monotonic() + 10
        while True:
            try:
                element = script(expression)
                if element:
                    call("WebDriver:ElementClick", {"id": element["element-6066-11e4-a52e-4f735466cecf"]})
                    return
            except RuntimeError as error:
                detail = error.args[0] if error.args else None
                if not isinstance(detail, dict) or detail.get("error") != "stale element reference":
                    raise
            if time.monotonic() > end:
                raise RuntimeError("Timed out locating a current native click target")
            time.sleep(.1)

    session = call("WebDriver:NewSession", {"capabilities": {"alwaysMatch": {}}})
    addon = call("Addon:Install", {
        "path": os.path.abspath("packages/browser-extension/dist/grove-firefox.zip"),
        "temporary": True,
    })
    assert addon["value"] == "grove@usegrove.cloud"
    call("Marionette:SetContext", {"value": "chrome"})
    uuid = script('return JSON.parse(Services.prefs.getStringPref("extensions.webextensions.uuids"))["grove@usegrove.cloud"];')
    call("Marionette:SetContext", {"value": "content"})
    class LocalPage(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(b'<!doctype html><html lang="en"><label>Message<textarea rows="8"></textarea></label></html>')

        def log_message(self, *args):
            pass

    with HTTPServer(("127.0.0.1", 0), LocalPage) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        call("WebDriver:Navigate", {"url": "http://127.0.0.1:%d/" % server.server_port})
        server.shutdown()
    call("Marionette:SetContext", {"value": "chrome"})
    script("Services.io.offline = true;")
    call("Marionette:SetContext", {"value": "content"})
    script('const note=document.querySelector("textarea"); note.focus();note.value="This is a sentnce. This is a apple.";note.dispatchEvent(new Event("input",{bubbles:true}));')
    wait_for('document.querySelector("div[data-grove-writing-ui]")?.shadowRoot.querySelector("mark.spelling")?.textContent === "sentnce"')
    assert script('return document.querySelector("div[data-grove-writing-ui]").shadowRoot.querySelector("mark.grammar").textContent;') == 'a'
    # Use native clicks: popup controls intentionally reject scripted gestures.
    shadow = 'document.querySelector("div[data-grove-writing-ui]").shadowRoot'
    click_current('return ' + shadow + '.querySelector(".badge");')
    wait_for('!' + shadow + '.querySelector(".card").hidden')
    click_current('return ' + shadow + '.querySelector(\'.issue-label[data-original="sentnce"]\');')
    wait_for(shadow + '.querySelector(".review-title").textContent==="Spelling"')
    assert script('return getComputedStyle(' + shadow + '.querySelector(".card")).position;') == 'fixed'
    click_current('return ' + shadow + '.querySelector("summary");')
    assert script('return ' + shadow + '.querySelector("details").open;') is True
    click_current('return ' + shadow + '.querySelector(".replacement");')
    assert script('return document.querySelector("textarea").value;') == 'This is a sentence. This is a apple.'
    call("WebDriver:PerformActions", {"actions": [{
        "type": "key", "id": "history", "actions": [
            {"type": "keyDown", "value": "\ue009"},
            {"type": "keyDown", "value": "z"},
            {"type": "keyUp", "value": "z"},
            {"type": "keyUp", "value": "\ue009"},
        ],
    }]})
    assert script('return document.querySelector("textarea").value;') == 'This is a sentnce. This is a apple.'
    call("Marionette:SetContext", {"value": "chrome"})
    script("Services.io.offline = false;")
    call("Marionette:SetContext", {"value": "content"})
    call("WebDriver:Navigate", {"url": "moz-extension://" + uuid + "/panel.html"})
    assert script("return document.title;") == "Grove"
    asynchronous('''
      const host=window.browser,background=await host.runtime.getBackgroundPage();
      const key=`oauth:https://api.grovenote.app|https://clerk.grovenote.app|${host.identity.getRedirectURL()}`;
      await host.storage.session.set({[`${key}:tokens`]:{access_token:"fixture-token",token_type:"Bearer",expires_in:3600},[`${key}:expires`]:Date.now()+3600000});
      const accountId="00000000-0000-4000-a000-000000000001",connectionId="00000000-0000-4000-a000-000000000002",notes=[],proofing=new Map();
      background.proofingInputs=[];
      background.fetch=async(input,init)=>{
        const path=new URL(String(input)).pathname;let data;
        if(path==="/v1/browser/connect")data={accountId,connectionId,capabilities:["memory:read","memory:write"],grant:{personal:true,allProjects:false,projectIds:[]}};
        else if(path==="/v1/tools/notebooks")data={items:[],nextCursor:null};
        else if(path==="/v1/browser/proofing/consent"){
          const body=JSON.parse(init.body);
          if(init.method==="PUT")proofing.set(body.site,{enabled:body.enabled,automatic:body.automatic});
          data=proofing.get(body.site)??{enabled:false,automatic:false};
        }else if(path==="/v1/browser/proofing/check"){
          const body=JSON.parse(init.body);background.proofingInputs.push(body);
          if(!proofing.get(body.site)?.enabled)throw new Error("Enhanced consent required");
          const from=body.text.indexOf("your");
          data={revision:body.revision,complete:true,issues:from<0?[]:[{id:`confusion:${from}:${from+4}`,rule:"confusion",message:"confusion",from,to:from+4,original:"your",replacements:["you're"]}]};
        }
        else if(path==="/v1/browser/captures"){
          const body=JSON.parse(init.body);data={id:crypto.randomUUID(),projectId:null,content:body.content,kind:"fact",version:1,status:"active",source:{agent:"api"},taskId:null,expiresAt:null,purgeAt:null,indexing:"pending",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};notes.push(data);
        }else if(path==="/v1/memories/search"||path==="/v1/browser/pages")data={items:notes,nextCursor:null};
        else if(path.startsWith("/v1/memories/"))data=notes.find(note=>path.endsWith(note.id));
        else throw new Error("Unexpected fixture request");
        return Response.json({success:true,data});
      };
      return true;
    ''')
    # Keep the fixture's JS realm alive: reloading destroys the panel-owned fetch
    # function assigned to the background page. Reconnect via the trusted runtime
    # configuration messages and observe the mounted panel's storage updates.
    assert asynchronous('return (await browser.runtime.sendMessage({kind:"configure",windowId:(await browser.windows.getCurrent()).id,payload:{enabled:false}})).ok;') is True
    wait_for('document.getElementById("extension-toggle").getAttribute("aria-checked")==="false"')
    assert asynchronous('return (await browser.runtime.sendMessage({kind:"configure",windowId:(await browser.windows.getCurrent()).id,payload:{enabled:true}})).ok;') is True
    wait_for('document.getElementById("extension-toggle").getAttribute("aria-checked")==="true"')
    wait_for('!document.querySelector("[data-nav=search]").disabled')
    script('document.querySelector("[data-nav=settings]").click();')
    wait_for('!document.getElementById("enhanced-enabled").disabled')
    element = call("WebDriver:FindElement", {"using": "css selector", "value": "#enhanced-enabled"})
    call("WebDriver:ElementClick", {"id": element["value"]["element-6066-11e4-a52e-4f735466cecf"]})
    wait_for('document.getElementById("enhanced-status").textContent==="Enhanced checks allowed here."')
    assert script('return document.getElementById("enhanced-automatic").checked;') is False
    script('document.querySelector("[data-nav=capture]").click(); return true;')
    wait_for('!document.getElementById("workspace").hidden')
    script('document.getElementById("note").value="Private first paragraph.\\n\\nI hope your well. sentnce";document.getElementById("note").setSelectionRange(55,55);document.getElementById("note").dispatchEvent(new Event("input",{bubbles:true}));')
    wait_for('!document.getElementById("writing-review").hidden')
    assert asynchronous('return (await browser.runtime.getBackgroundPage()).proofingInputs.length;') == 0
    element = call("WebDriver:FindElement", {"using": "css selector", "value": "#writing-review"})
    call("WebDriver:ElementClick", {"id": element["value"]["element-6066-11e4-a52e-4f735466cecf"]})
    wait_for('Array.from(document.querySelectorAll("[data-grove-writing-ui]")).some(host=>host.shadowRoot?.querySelector(\'.issue-label[data-original="your"]\'))')
    proofing = asynchronous('return (await browser.runtime.getBackgroundPage()).proofingInputs;')
    assert len(proofing) == 1 and proofing[0]["mode"] == "manual" and proofing[0]["site"] == "grove-extension-editor"
    assert proofing[0]["text"] == "I hope your well. sentnce"
    script('document.querySelector("[data-nav=settings]").click();')
    wait_for('!document.getElementById("enhanced-enabled").disabled')
    element = call("WebDriver:FindElement", {"using": "css selector", "value": "#enhanced-enabled"})
    call("WebDriver:ElementClick", {"id": element["value"]["element-6066-11e4-a52e-4f735466cecf"]})
    wait_for('document.getElementById("enhanced-status").textContent==="Enhanced checks are off here."')
    script('document.querySelector("[data-nav=capture]").click();')
    script('document.getElementById("note").value="# Native Firefox note\\n\\n- **Readable**";document.getElementById("note").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("capture-form").requestSubmit();')
    wait_for('document.getElementById("save-state").textContent.includes("Saved.")')
    script('document.querySelector("[data-nav=search]").click();document.getElementById("query").value="native Firefox";document.getElementById("query").dispatchEvent(new Event("input",{bubbles:true}));')
    assert wait_for('document.querySelector(".note-row .note-preview h2")?.textContent') == "Native Firefox note"
    assert script('return document.querySelector(".note-row .note-preview strong").textContent;') == "Readable"
    script('document.querySelector(".note-menu").open=true;document.querySelector(".note-row .open-note").click();')
    wait_for('document.getElementById("reader").open')
    assert script('return document.querySelector("#reader-content h2").textContent;') == "Native Firefox note"
    assert script('return document.querySelector("#reader-content strong").textContent;') == "Readable"
    script('document.getElementById("copy-note").click();')
    wait_for('document.getElementById("reader-copy-state").textContent')
    # A real WebDriver click supplies the gesture for the native Firefox API.
    script('document.getElementById("reader").close();const button=document.createElement("button");button.id="native-host-probe";button.textContent="Native sidebar probe";button.onclick=()=>window.browser.sidebarAction.open();document.body.prepend(button);')
    element = call("WebDriver:FindElement", {"using": "css selector", "value": "#native-host-probe"})
    call("WebDriver:ElementClick", {"id": element["value"]["element-6066-11e4-a52e-4f735466cecf"]})
    call("Marionette:SetContext", {"value": "chrome"})
    sidebar = script("return {open:window.SidebarController.isOpen,id:window.SidebarController.currentID};")
    assert sidebar == {"open": True, "id": "grove_usegrove_cloud-sidebar-action"}, sidebar
    call("Marionette:SetContext", {"value": "chrome"})
    script("Services.io.offline = true;")
    call("Marionette:SetContext", {"value": "content"})
    for locale, text, expected in [
        ("en-US", "The coluor is wrong.", "color"),
        ("en-CA", "The coluor is wrong.", "colour"),
        ("en-GB", "The coluor is wrong.", "colour"),
        ("en-AU", "The coluor is wrong.", "colour"),
        ("en-NZ", "The coluor is wrong.", "colour"),
        ("en-ZA", "The coluor is wrong.", "colour"),
        ("fr-FR", "L’ordinnateur est prêt.", "ordinateur"),
        ("fr-CA", "L’ordinnateur est prêt.", "ordinateur"),
        ("fr-BE", "L’ordinnateur est prêt.", "ordinateur"),
        ("fr-CH", "L’ordinnateur est prêt.", "ordinateur"),
        ("de-DE", "Der Computter ist bereit.", "Computer"),
        ("de-AT", "Der Computter ist bereit.", "Computer"),
        ("de-CH", "Die Straße ist breit.", "Strasse"),
    ]:
        script('document.querySelector("[data-nav=settings]").click();')
        language = locale[:2]
        script('const input=document.getElementById("writing-language");input.value=' + json.dumps(language) + ';input.dispatchEvent(new Event("change",{bubbles:true}));')
        wait_for('document.getElementById("writing-language").value===' + json.dumps(language))
        wait_for('Array.from(document.getElementById("writing-region").options).some(option=>option.value===' + json.dumps(locale) + ')')
        script('const input=document.getElementById("writing-region");input.value=' + json.dumps(locale) + ';input.dispatchEvent(new Event("change",{bubbles:true}));')
        wait_for('document.getElementById("writing-locale-label").textContent.includes(' + json.dumps({"en": "English", "fr": "French", "de": "German"}[language]) + ')')
        if language != "en":
            assert script('return document.getElementById("writing-ai-rewrites").disabled;') is True
        script('document.querySelector("[data-nav=capture]").click();const note=document.getElementById("note");note.focus();note.value=' + json.dumps(text) + ';note.dispatchEvent(new Event("input",{bubbles:true}));')
        original = "coluor" if language == "en" else "ordinnateur" if language == "fr" else "Straße" if locale == "de-CH" else "Computter"
        wait_for('Array.from(document.querySelectorAll("[data-grove-writing-ui]")).some(host=>Array.from(host.shadowRoot?.querySelectorAll("mark.spelling")??[]).some(mark=>mark.textContent===' + json.dumps(original) + '))')
        # After opening the native sidebar, scrolling to the toolbar button can
        # hide the source. Enter from the visible editor instead, with native keys.
        script('const note=document.getElementById("note");note.focus();note.setSelectionRange(0,0);note.scrollIntoView({block:"center"});')
        call("WebDriver:PerformActions", {"actions": [{
            "type": "key", "id": "writing-review", "actions": [
                {"type": "keyDown", "value": "\ue00a"},
                {"type": "keyDown", "value": "\ue007"},
                {"type": "keyUp", "value": "\ue007"},
                {"type": "keyUp", "value": "\ue00a"},
            ],
        }]})
        wait_for('Array.from(document.querySelectorAll("[data-grove-writing-ui]")).some(host=>host.shadowRoot?.querySelector(".card")?.hidden===false&&host.shadowRoot.activeElement?.dataset.original===' + json.dumps(original) + ')')
        call("WebDriver:PerformActions", {"actions": [{
            "type": "key", "id": "choose-issue", "actions": [
                {"type": "keyDown", "value": "\ue007"},
                {"type": "keyUp", "value": "\ue007"},
            ],
        }]})
        wait_for('Array.from(document.querySelectorAll("[data-grove-writing-ui]")).some(host=>host.shadowRoot?.querySelector(".card")?.hidden===false&&Array.from(host.shadowRoot.querySelectorAll(".replacement")).some(button=>button.textContent===' + json.dumps(expected) + '))')
    print("PASS Firefox", session["capabilities"]["browserVersion"], "temporary install, local correction/Options/native Undo, 13 offline regional spelling choices, separate enhanced consent, bounded manual paragraph, native sidebar, capture/search/reader (synthetic HTTP/auth)")
    call("Marionette:Quit", {"flags": ["eAttemptQuit"]})
finally:
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        process.terminate()
        process.wait(timeout=10)
    log.close()
