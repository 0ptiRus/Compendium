use gtk::{glib, prelude::*};

// Demo rows are test fixtures only; release builds do not compile this module.
pub fn seed(store: &mut crate::storage::Store, app_dir: &std::path::Path) -> Result<(), Box<dyn std::error::Error>> {
    let Some(dir) = std::env::var_os("COMPENDIUM_TEST_DIR").map(std::path::PathBuf::from) else { return Ok(()); };
    assert!(dir.is_absolute() && dir.is_dir());
    assert_eq!(std::env::var_os("XDG_DATA_HOME"), Some(dir.clone().into_os_string()));
    assert_eq!(app_dir, dir.join("app.compendium.glossary"));
    if std::env::var_os("TEST_EMPTY").is_none() && store.load()?.is_none() {
        let fixture = serde_json::from_str(include_str!("smoke-fixture.json"))?;
        store.save(&fixture)?;
    }
    Ok(())
}

fn run_empty(window: tauri::WebviewWindow) {
    window.eval(r#"setTimeout(async()=>{
      const $=s=>document.querySelector(s), pause=()=>new Promise(r=>setTimeout(r,500));
      const load=()=>window.__TAURI_INTERNALS__.invoke('load');
      const check=(v,m)=>{if(!v)throw Error(m)};
      try {
        check($('.empty-library') && !$('nav [data-act^=go]') && !(await load()).books.length,'fresh library must be empty');
        $('[data-act=settings]').click();
        check($('.assistant[open]'),'AI settings must work without a glossary');
        $('.assistant .dismiss').click();
        $('.empty-library [data-act=new]').click();
        for (const [k,v] of Object.entries({name:'QA',from:'Немецкий',to:'Французский'}))
          $(`#modal input[name=${k}]`).value=v;
        $('#modal .primary').click();
        await pause();
        const book=(await load()).books[0];
        check(book?.name==='QA' && book.from==='Немецкий' && book.to==='Французский' && !book.rows.length,'glossary did not persist');
        $('[data-act=edit]').click();
        $('#modal [data-act=remove]').click();
        $('#modal .primary').click();
        await pause();
        check($('.empty-library') && !(await load()).books.length,'deleting last glossary left a placeholder');
        await window.flushAndClose();
      } catch(e) { document.title=`Empty library smoke failed: ${e.message}`; throw e; }
    },200)"#).unwrap();
}

// Verify extraction and selective apply in a native WebView with isolated data.
fn run_extraction(window: tauri::WebviewWindow) {
    window.eval(r#"setTimeout(async()=>{
      const $=s=>document.querySelector(s), pause=ms=>new Promise(r=>setTimeout(r,ms));
      const ipc=(cmd,arg)=>window.__TAURI_INTERNALS__.invoke(cmd,arg);
      const check=(v,msg)=>{if(!v)throw Error(msg);};
      async function waitFor(f,ms=120000){for(let i=0;i<ms/200;i++){if(f())return;await pause(200)}throw Error($('.assistant .issue')?.textContent||'screen timeout')}
      try {
        $('[data-act=theme]').click();document.querySelectorAll('.pop button')[1].click();
        check(!document.body.classList.contains('dark'),'light theme not selected');
        $('[data-act=extract]').click();
        check($('.extract-source'),'missing extraction action');
        $('.assistant .dismiss').click();
        $('[data-act=theme]').click();document.querySelectorAll('.pop button')[2].click();
        check(document.body.classList.contains('dark'),'dark theme not selected');
        $('[data-act=extract]').click();
        check($('.assistant .primary').disabled,'empty source can be submitted');
        const source='The Armour Class determines whether an attack hits. A Legendary Resistance lets the creature turn a failed save into a success. Counterspell interrupts Spellcasting. A Lair Action occurs on initiative count 20. A creature that enters an Antimagic Field loses access to Magical Effects.';
        const data=new DataTransfer();data.items.add(new File([source],'article.txt',{type:'text/plain'}));
        const file=$('.extract-file');file.files=data.files;file.dispatchEvent(new Event('change'));
        await waitFor(()=>$('.extract-source').value===source,3000);
        const before=(await ipc('load')).books[0];
        $('.assistant .primary').click();
        await waitFor(()=>$('.extract-candidate')||$('.assistant .issue'));
        check(!$('.assistant .issue'),$('.assistant .issue')?.textContent);
        const rows=[...document.querySelectorAll('.extract-candidate')];
        check(rows.length>=2,'not enough suggestions from the test passage');
        for(const row of rows){
          const term=row.querySelector('input[type=text]').value;
          check(source.includes(term),'suggestion does not occur in source');
          check(row.querySelector('small').textContent.includes(term),'missing evidence');
          check(term.toLowerCase()!=='armour class','existing term duplicated');
        }
        check(JSON.stringify(before)==JSON.stringify((await ipc('load')).books[0]),'preview wrote to SQLite');
        rows[0].querySelector('input[type=checkbox]').click();
        const selected=rows.slice(1).map(row=>row.querySelector('input[type=text]').value);
        $('.assistant .primary').click();await pause(700);
        const after=(await ipc('load')).books[0];
        check(after.topic===before.topic,'existing topic changed');
        check(JSON.stringify(before.rows)===JSON.stringify(after.rows.slice(0,before.rows.length)),'existing rows changed');
        check(JSON.stringify(after.rows.slice(before.rows.length))===JSON.stringify(selected.map(s=>[s,'','',0])),'unchecked term added or context stored');
      } catch(e) {
        const lib=await ipc('load');lib.books[2].rows[0][2]='EXTRACT_FAIL: '+e.message;
        await ipc('save',{library:lib});await ipc('finish');return;
      }
      await window.flushAndClose();
    },200)"#).unwrap();
}

// Fresh and already signed-in flows in the native WebView, under isolated data.
fn run_ai(window: tauri::WebviewWindow, provider: &str) {
    assert!(matches!(provider, "login" | "cancel-download" | "codex"));
    let script = r#"setTimeout(async()=>{
      const $=s=>document.querySelector(s), pause=ms=>new Promise(r=>setTimeout(r,ms));
      const click=s=>$(s).click(), primary=()=>click('.assistant .primary');
      const field=(s,v)=>{const el=$(s);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));};
      const ipc=(cmd,arg)=>window.__TAURI_INTERNALS__.invoke(cmd,arg);
      const check=(v,msg)=>{if(!v)throw Error(msg);};
      const until=async(test,count=60)=>{for(let i=0;i<count;i++){if(test())return;await pause(250)}throw Error($('.assistant .issue')?.textContent||'Timed out waiting for screen');};
      const mode=__MODE__;
      try {
        if(mode!=='codex') {
          check(await ipc('chatgpt_status')==='not_installed','Runtime already installed');
          click('[data-act=ai]');
          await until(()=>$('.assistant .primary')?.textContent==='Войти в ChatGPT');
          check(!$('.assistant .provider'),'Advanced settings were shown on first use');
          primary();
          await until(()=>$('.account-status')?.textContent.includes('100 МБ'));
          if(mode==='login')await until(()=>$('.account-status')?.textContent.includes('Пароль вводится'),1920);
          primary();check(!$('.assistant'),'Did not close after cancellation');
          await pause(500);
          check(await ipc('chatgpt_status')===(mode==='login'?'signed_out':'not_installed'),'Incorrect status after cancellation');
          click('[data-act=settings]');
          await until(()=>$('.assistant .primary')?.textContent==='Войти в ChatGPT');
          click('.assistant .other');click('.assistant .provider');
          const providers=[...document.querySelectorAll('.assistant .pop button')].map(e=>e.textContent.trim());
          check(providers.join('|')==='ChatGPT|OpenAI API|Совместимый с OpenAI','Unexpected provider list');
          document.querySelectorAll('.assistant .pop button')[2].click();
          check($('.assistant #base')&&$('.assistant #model'),'Compatible API settings missing');
          click('.assistant .dismiss');
          const lib=await ipc('load');
          check(lib.books[0].rows[7][1]==='','Sign-in touched glossary content');
          lib.books[2].rows[0][2]='AUTH_SMOKE_OK';
          await ipc('save',{library:lib});await ipc('finish');return;
        }
        check(await ipc('chatgpt_status')==='connected','Account not signed in');
        for(const [i,term] of [[7,'Apple'],[9,'Pear'],[10,'House']])field(`tr[data-i="${i}"] input[data-j="0"]`,term);
        click('[data-act=ai]');await until(()=>$('.assistant .sample-ai'));check($('.assistant .sample-ai').textContent==='Apple · Pear · House','Unexpected terms selected');
        primary();
        for(let i=0;i<500&&!$('.assistant .suggestions');i++)await pause(250);
        check(!$('.assistant .issue'),$('.assistant .issue')?.textContent);
        const suggestions=[...document.querySelectorAll('.suggestions label')];
        check(suggestions.length===3,'Incomplete results');
        const before=(await ipc('load')).books[0].rows;
        check([7,9,10].every(i=>!before[i][1]),'Preview modified stored translations');
        suggestions[1].querySelector('input[type=checkbox]').click();
        suggestions[2].querySelector('input[type=text]').value='Дом (проверка редактирования)';
        primary();await pause(750);
        const after=(await ipc('load')).books[0].rows;
        check(after[7][1]&&after[7][3]===2,'Suggestion not saved');
        check(after[9][1]===''&&after[10][1]==='Дом (проверка редактирования)','Selection or editing not saved correctly');
        check(JSON.stringify(before[0])===JSON.stringify(after[0]),'Existing translation changed');
      } catch(e) {
        const lib=await ipc('load');
        lib.books[2].rows[0][2]=`AI smoke failed: ${e.message}`;
        await ipc('save',{library:lib});
        await ipc('finish');
        return;
      }
      await window.flushAndClose();
    },200)"#;
    window
        .eval(script.replace("__MODE__", &serde_json::to_string(provider).unwrap()))
        .unwrap();
}

fn run_merge(window: tauri::WebviewWindow, dir: &std::path::Path, xlsx: bool) {
    let path = dir.join(if xlsx { "merge.xlsx" } else { "merge.csv" });
    let rows = [
        [
            "Term (EN)",
            if xlsx { "Translation (FR)" } else { "Translation (RU)" },
            "Note",
            "Status",
        ],
        ["Ability check", "Испытание", "", "Reviewed"],
        ["Cantrip", "Чары", "", "Reviewed"],
        ["Armour class", "Класс брони", "", ""],
        ["<kbd>Save point</kbd>", "Точка сохранения", "", ""],
        ["Case", "Чехол", "", ""],
        ["Case", "Дело", "", ""],
    ];
    assert!(!path.exists());
    if xlsx {
        let mut book = rust_xlsxwriter::Workbook::new();
        let sheet = book.add_worksheet();
        for (i, row) in rows.iter().enumerate() {
            for (j, value) in row.iter().enumerate() {
                sheet.write_string(i as u32, j as u16, *value).unwrap();
            }
        }
        book.save(&path).unwrap();
    } else {
        let mut writer = csv::Writer::from_path(&path).unwrap();
        for row in rows {
            writer.write_record(row).unwrap();
        }
        writer.flush().unwrap();
    }
    let capture = std::env::var_os("TEST_MERGE_CAPTURE").is_some();
    let script = include_str!("merge-smoke.js")
        .replace("__PAIR_MISMATCH__", if xlsx { "true" } else { "false" })
        .replace("__CAPTURE__", if capture { "true" } else { "false" });
    if let Ok(mode) = std::env::var("TEST_IMPORT_UNDO") {
        run_import_undo(&window, &mode);
    } else {
        window.eval(script).unwrap();
    }
    glib::timeout_add_local(std::time::Duration::from_millis(250), move || {
        for dialog in gtk::Window::list_toplevels()
            .into_iter()
            .filter_map(|w| w.downcast::<gtk::FileChooserDialog>().ok())
            .filter(|w| w.is_visible())
        {
            if dialog.filename() == Some(path.clone()) {
                dialog.response(gtk::ResponseType::Accept);
            } else {
                dialog.set_filename(&path);
            }
        }
        glib::ControlFlow::Continue
    });
}

fn run_import_undo(window: &tauri::WebviewWindow, mode: &str) {
    assert!(matches!(mode, "merge" | "create" | "resume" | "block"));
    let script = include_str!("import-undo-smoke.js").replace("__MODE__", &serde_json::to_string(mode).unwrap());
    window.eval(script).unwrap();
}

fn run_backup(window: tauri::WebviewWindow, dir: &std::path::Path) {
    let path = dir.join("QA – копия.compendium-backup.json");
    let restored = dir.join("app.compendium.glossary/backups").is_dir();
    let script = include_str!("backup-smoke.js")
        .replace("__RESTORED__", if restored { "true" } else { "false" })
        .replace("__ENGLISH__", if std::env::var_os("TEST_EN").is_some() { "true" } else { "false" });
    window.eval(script).unwrap();
    if restored { return; }
    let mut cancelled = false;
    glib::timeout_add_local(std::time::Duration::from_millis(250), move || {
        if let Some(dialog) = gtk::Window::list_toplevels()
            .into_iter()
            .filter_map(|w| w.downcast::<gtk::FileChooserDialog>().ok())
            .find(|w| w.is_visible())
        {
            match dialog.action() {
                gtk::FileChooserAction::Save => {
                    let suggested = dialog.current_name().unwrap();
                    assert!(suggested.starts_with("Compendium-20") || suggested == path.file_name().unwrap().to_str().unwrap());
                    if dialog.filename().as_deref() == Some(&path) {
                        dialog.response(gtk::ResponseType::Accept);
                    } else {
                        assert!(dialog.set_current_folder(path.parent().unwrap()));
                        dialog.set_current_name(path.file_name().unwrap().to_str().unwrap());
                    }
                }
                gtk::FileChooserAction::Open if !cancelled => {
                    cancelled = true;
                    dialog.response(gtk::ResponseType::Cancel);
                }
                gtk::FileChooserAction::Open => {
                    if dialog.filename().as_deref() == Some(&path) {
                        dialog.response(gtk::ResponseType::Accept);
                    } else {
                        dialog.set_filename(&path);
                    }
                }
                _ => panic!("unexpected backup chooser action"),
            }
        }
        glib::ControlFlow::Continue
    });
}

pub fn run(window: tauri::WebviewWindow) {
    let dir = std::env::var_os("COMPENDIUM_TEST_DIR")
        .map(std::path::PathBuf::from)
        .unwrap();
    assert!(dir.is_absolute() && dir.is_dir() && !dir.join("test.csv").exists());
    assert_eq!(
        std::env::var_os("XDG_DATA_HOME"),
        Some(dir.clone().into_os_string())
    );
    if std::env::var_os("TEST_BACKUP").is_some() {
        run_backup(window, &dir);
        return;
    }
    if std::env::var("TEST_IMPORT_UNDO").as_deref() == Ok("resume") {
        run_import_undo(&window, "resume");
        return;
    }
    if let Ok(format) = std::env::var("TEST_MERGE") {
        assert!(matches!(format.as_str(), "csv" | "xlsx"));
        run_merge(window, &dir, format == "xlsx");
        return;
    }
    if std::env::var_os("TEST_EMPTY").is_some() {
        run_empty(window);
        return;
    }
    if let Ok(provider) = std::env::var("TEST_AI") {
        if provider == "extract" {
            run_extraction(window);
        } else {
            run_ai(window, &provider);
        }
        return;
    }
    let xlsx = std::env::var_os("TEST_XLSX").is_some();
    let english = std::env::var_os("TEST_EN").is_some();
    let docx = std::env::var_os("TEST_DOCX").is_some();
    let ext = if docx {
        "docx"
    } else if xlsx {
        "xlsx"
    } else {
        "csv"
    };
    let name = format!("Baldur’s Gate 3.{ext}");
    assert!(!dir.join(&name).exists());
    let click=format!("document.querySelector('[data-act=export]').click(); document.querySelectorAll('.pop button')[{}].click()",if docx{2}else{usize::from(xlsx)});
    let mut step = 0;
    let mut ticks = 0;
    glib::timeout_add_local(std::time::Duration::from_millis(300), move || {
        ticks += 1;
        let chooser = gtk::Window::list_toplevels()
            .into_iter()
            .filter_map(|w| w.downcast::<gtk::FileChooserDialog>().ok())
            .find(|w| w.is_visible());
        eprintln!("tick={ticks} stage={step} chooser={}", chooser.is_some());
        match (step, chooser) {
            (0, None) => {
                if english {
                    window.eval("document.querySelector('[data-act=lang]').click();document.querySelectorAll('.pop button')[1].click()").unwrap();
                }
                window.eval(r#"const grip=document.querySelector('.grip'),head=grip.parentElement,oldWidth=head.offsetWidth;grip.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true}));if(head.offsetWidth>oldWidth+25){grip.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));if(Math.abs(head.offsetWidth-oldWidth)<2){document.querySelector('[data-act=export]').click();document.querySelector('.pop button').click()}}"#).unwrap();
                step += 1
            }
            (2, None) => {
                window.eval(&click).unwrap();
                step += 1
            }
            (1, Some(w)) => {
                w.response(gtk::ResponseType::Cancel);
                step += 1
            }
            (3, Some(w)) => {
                assert!(w.set_current_folder(&dir));
                assert_eq!(w.current_name().as_deref(), Some(name.as_str()));
                eprintln!("suggested={name}");
                step += 1
            }
            (4, Some(w)) if w.filename() == Some(dir.join(&name)) => {
                w.response(gtk::ResponseType::Accept);
                step += 1
            }
            (5, None) if dir.join(&name).is_file() => {
                eprintln!("EXPORT_OK");
                if docx {
                    window.close().unwrap();
                    return glib::ControlFlow::Break;
                }
                window
                    .eval("document.querySelector('[data-act=import]').click()")
                    .unwrap();
                step += 1;
            }
            (6, Some(w)) => {
                w.set_filename(dir.join(&name));
                step += 1;
            }
            (7, Some(w)) if w.filename() == Some(dir.join(&name)) => {
                w.response(gtk::ResponseType::Accept);
                step += 1;
            }
            (8, None) => {
                window.eval(r#"(async()=>{
              const $=s=>document.querySelector(s),count=()=>document.querySelectorAll('tbody tr').length;
              if(!$('.importer')||!$('#hasHeading').checked)return;
              $('#modal .primary').click();
              for(let i=0;i<30&&document.querySelectorAll('nav button').length!==4;i++)await new Promise(r=>setTimeout(r,50));
              if(count()!==12||document.querySelectorAll('nav button').length!==4)return;
              const add=()=> $('[data-act=add]').click();add();if(count()!==13)return;
              $('tbody tr:last-child input[data-j="1"]').focus();if(count()!==13)return;
              $('#query').focus();if(count()!==12)return;
              add();$('h1').click();if(count()!==12)return;
              add();const note=$('tbody tr:last-child input[data-j="2"]');note.value='note only';note.dispatchEvent(new Event('input',{bubbles:true}));$('#query').focus();if(count()!==13)return;
              add();$('h1').click();if(count()===13)document.title='Compendium test OK';
            })()"#).unwrap();
                step += 1;
            }
            (9, None) if ticks > 13 => {
                window.close().unwrap();
                return glib::ControlFlow::Break;
            }
            _ => {}
        }
        glib::ControlFlow::Continue
    });
}
