/**
 * PDF apolikace
 * Všechny operace probíhají lokálně v prohlížeči uživatele
 */

// Nastavení PDF.js workeru pro rendering náhledů
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// --- GLOBÁLNÍ PROMĚNNÉ ---
let pdfRegistry = {};      // Pro Merge: ukládá binární data souborů
let pagesData = [];        // Pro Merge: metadata jednotlivých stránek
let imagesToZip = [];      // Pro JPG: seznam vygenerovaných obrázků
let editRotationData = {}; // Pro Edit: pamatuje si úhel otočení stránek
let editFileBuffer = null; // Pro Edit: buffer právě upravovaného souboru

/**
 * 1. PŘEPÍNÁNÍ ZÁLOŽEK
 */
function openTab(evt, tabName) {
    // Skrytí všech sekcí a deaktivace tlačítek v menu
    document.querySelectorAll(".tab-content").forEach(c => c.classList.remove("active"));
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
    // Aktivace vybrané záložky a tlačítka
    document.getElementById(tabName).classList.add("active");
    evt.currentTarget.classList.add("active");
}

/**
 * POMOCNÁ FUNKCE: STAŽENÍ SOUBORU
 */
const downloadBlob = (blob, filename) => {
    // Vytvoření dočasného odkazu pro stažení blobu (souboru)
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
};

/**
 * 2. NÁSTROJ: PDF DO JPG
 */
const imgInput = document.getElementById('pdf-to-img-input'), 
      zipBtn = document.getElementById('download-zip-btn'), 
      imgPreview = document.getElementById('img-preview');

// Zpracování PDF souborů po výběru uživatelem
imgInput?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files);
    if (!files.length) return;

    imgPreview.innerHTML = '<p>Generuji náhledy...</p>';
    imagesToZip = []; imgPreview.innerHTML = '';

    for (const file of files) {
        // Načtení dokumentu a iterace skrze stránky
        const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i), vp = page.getViewport({ scale: 1.5 });
            const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
            canvas.height = vp.height; canvas.width = vp.width;
            // Vykreslení stránky na plátno (canvas)
            await page.render({ canvasContext: ctx, viewport: vp }).promise;
            
            // Uložení obrazových dat pro pozdější stažení v ZIPu
            imagesToZip.push({ 
                name: `${file.name.replace('.pdf','')}_s${i}.jpg`, 
                data: canvas.toDataURL('image/jpeg', 0.8).split(',')[1] 
            });

            // Vytvoření karty s náhledem v rozhraní
            const card = document.createElement('div'); card.className = 'pdf-card';
            card.innerHTML = `<div class="page-label">s. ${i}</div>`;
            card.prepend(canvas); imgPreview.appendChild(card);
        }
    }
    zipBtn.style.display = 'block';
});

// Zabalení všech připravených obrázků do ZIP archivu
zipBtn?.addEventListener('click', async () => {
    const zip = new JSZip();
    imagesToZip.forEach(img => zip.file(img.name, img.data, { base64: true }));
    downloadBlob(await zip.generateAsync({ type: "blob" }), "prevedene_obrazky.zip");
});

/**
 * 3. NÁSTROJ: SLOUČIT PDF (Merge & Reorder)
 */
const mergeInput = document.getElementById('merge-input'), 
      mergeBtn = document.getElementById('merge-btn'), 
      mergePreview = document.getElementById('merge-preview');

// Aktivace knihovny Sortable pro možnost přetahování náhledů
if (mergePreview) new Sortable(mergePreview, { animation: 150, ghostClass: 'sortable-ghost' });

// Načtení více PDF dokumentů a příprava jejich stránek k řazení
mergeInput?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files);
    mergePreview.innerHTML = '<p>Načítám soubory...</p>';
    for (const file of files) {
        const fId = `f${Date.now()}${Math.random()}`, buf = await file.arrayBuffer();
        pdfRegistry[fId] = buf; // Uložení binárních dat pro pozdější spojení
        const pdf = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;

        for (let i = 1; i <= pdf.numPages; i++) {
            // Vytvoření malého náhledu pro každou stránku
            const page = await pdf.getPage(i), vp = page.getViewport({ scale: 0.4 }), canvas = document.createElement('canvas');
            canvas.height = vp.height; canvas.width = vp.width;
            await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;

            const pId = `p${Date.now()}${Math.random()}`;
            pagesData.push({ id: pId, fileId: fId, pageIndex: i - 1 });

            // Přidání karty stránky do mřížky pro řazení
            const card = document.createElement('div'); card.className = 'pdf-card'; card.dataset.id = pId;
            card.innerHTML = `<div class="page-label">${file.name.substring(0,8)}..</div>`;
            card.prepend(canvas); mergePreview.appendChild(card);
        }
    }
    mergePreview.querySelector('p')?.remove(); mergeBtn.style.display = 'block';
});

// Finální spojení stránek do jednoho souboru podle aktuálního pořadí v UI
mergeBtn?.addEventListener('click', async () => {
    mergeBtn.innerText = "Skládám PDF..."; mergeBtn.disabled = true;
    const merged = await PDFLib.PDFDocument.create(), loaded = {};
    for (const card of mergePreview.querySelectorAll('.pdf-card')) {
        const info = pagesData.find(p => p.id === card.dataset.id);
        // Načtení originálního souboru pouze pokud ještě není v paměti
        if (!loaded[info.fileId]) loaded[info.fileId] = await PDFLib.PDFDocument.load(pdfRegistry[info.fileId]);
        const [cp] = await merged.copyPages(loaded[info.fileId], [info.pageIndex]);
        merged.addPage(cp);
    }
    downloadBlob(new Blob([await merged.save()], { type: 'application/pdf' }), "sloucene.pdf");
    mergeBtn.innerText = "Vytvořit sloučené PDF"; mergeBtn.disabled = false;
});

/**
 * 4. NÁSTROJ: POKROČILÁ KOMPRESE
 */
const cIn = document.getElementById('compress-input'), cBtn = document.getElementById('compress-go-btn'),
      scIn = document.getElementById('comp-scale'), quIn = document.getElementById('comp-quality'),
      scVal = document.getElementById('scale-val'), quVal = document.getElementById('quality-val');

// Dynamická aktualizace textu s hodnotami posuvníků
scIn.oninput = () => scVal.innerText = scIn.value;
quIn.oninput = () => quVal.innerText = quIn.value;

cIn?.addEventListener('change', () => { if(cIn.files[0]) cBtn.style.display = 'block'; });

// Proces komprese pomocí rasterizace stránek do JPG
cBtn?.addEventListener('click', async () => {
    cBtn.innerText = "Komprimuji..."; cBtn.disabled = true;
    const pdf = await pdfjsLib.getDocument({ data: await cIn.files[0].arrayBuffer() }).promise;
    const out = await PDFLib.PDFDocument.create();

    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i), vp = page.getViewport({ scale: parseFloat(scIn.value) });
        const canvas = document.createElement('canvas');
        canvas.height = vp.height; canvas.width = vp.width;
        // Vykreslení stránky s nastaveným měřítkem
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        // Převedení stránky na JPG s nastavenou kvalitou a vložení do nového PDF
        const jpg = await out.embedJpg(canvas.toDataURL('image/jpeg', parseInt(quIn.value)/100));
        out.addPage([vp.width, vp.height]).drawImage(jpg, { x: 0, y: 0, width: vp.width, height: vp.height });
    }
    downloadBlob(new Blob([await out.save()]), "komprimovane.pdf");
    cBtn.innerText = "Zkomprimovat PDF"; cBtn.disabled = false;
});

/**
 * 5. NÁSTROJ: EDIT (Split / Rotate / Reorder)
 */
const editIn = document.getElementById('edit-input'), 
      editPrev = document.getElementById('edit-preview'), 
      editSave = document.getElementById('edit-save-btn');

// Povolení řazení stránek uvnitř jednoho dokumentu
if (editPrev) new Sortable(editPrev, { animation: 150, ghostClass: 'sortable-ghost' });

// Načtení dokumentu pro "chirurgické" úpravy
editIn?.addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    editPrev.innerHTML = 'Načítám...'; editFileBuffer = await file.arrayBuffer(); editRotationData = {};
    const pdf = await pdfjsLib.getDocument({ data: editFileBuffer.slice(0) }).promise; editPrev.innerHTML = '';
    
    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i), vp = page.getViewport({ scale: 0.4 }), canvas = document.createElement('canvas');
        canvas.height = vp.height; canvas.width = vp.width;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        
        const pId = `e-p-${i}`; editRotationData[pId] = 0;
        const card = document.createElement('div'); card.className = 'pdf-card'; card.id = pId; card.dataset.origIdx = i - 1;
        // Tvorba karty s tlačítky pro rotaci a smazání stránky
        card.innerHTML = `<div class="page-label">s. ${i}</div><div style="margin-top:10px;display:flex;gap:5px;justify-content:center;">
            <button onclick="rotatePage('${pId}')" style="cursor:pointer;border:1px solid #FFD369;background:none;color:#FFD369;border-radius:5px;padding:5px;">🔄</button>
            <button onclick="this.parentElement.parentElement.remove()" style="cursor:pointer;border:1px solid red;background:none;color:red;border-radius:5px;padding:5px;">🗑️</button>
        </div>`;
        card.prepend(canvas); editPrev.appendChild(card);
    }
    editSave.style.display = 'block';
});

// Vizuální otočení náhledu stránky v rozhraní
window.rotatePage = (pId) => {
    editRotationData[pId] = (editRotationData[pId] + 90) % 360;
    document.getElementById(pId).querySelector('canvas').style.transform = `rotate(${editRotationData[pId]}deg)`;
};

// Vygenerování upraveného PDF se zohledněním rotací, nového pořadí a smazaných stran
editSave?.addEventListener('click', async () => {
    editSave.innerText = "Ukládám..."; editSave.disabled = true;
    const doc = await PDFLib.PDFDocument.load(editFileBuffer), out = await PDFLib.PDFDocument.create();
    for (const card of editPrev.querySelectorAll('.pdf-card')) {
        const idx = parseInt(card.dataset.origIdx);
        const [cp] = await out.copyPages(doc, [idx]);
        // Aplikace rotace na konkrétní stránku
        if (editRotationData[card.id]) cp.setRotation(PDFLib.degrees(editRotationData[card.id]));
        out.addPage(cp);
    }
    downloadBlob(new Blob([await out.save()], {type: 'application/pdf'}), "upravene.pdf");
    editSave.innerText = "Uložit změny a stáhnout"; editSave.disabled = false;
});