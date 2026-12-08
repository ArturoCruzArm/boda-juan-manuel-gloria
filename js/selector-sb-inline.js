// selector-sb-inline.js — Supabase sync para selectores inline Foro 7
// Slug: boda-juan-manuel-gloria | Storage key: boda_juan_gloria
(function () {
    const SUPABASE_URL  = 'https://nzpujmlienzfetqcgsxz.supabase.co';
    const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im56cHVqbWxpZW56ZmV0cWNnc3h6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ2ODYzMzYsImV4cCI6MjA5MDI2MjMzNn0.xl3lsb-KYj5tVLKTnzpbsdEGoV9ySnswH4eyRuyEH1s';
    const EVENTO_SLUG   = 'boda-juan-manuel-gloria';
    const SB_KEY        = 'boda_juan_gloria';
    const SB_H = { 'apikey': SUPABASE_ANON, 'Authorization': 'Bearer ' + SUPABASE_ANON, 'Content-Type': 'application/json' };

    const SESSION_KEY = 'foro7_sid';
    let sid = localStorage.getItem(SESSION_KEY);
    if (!sid) { sid = crypto.randomUUID(); localStorage.setItem(SESSION_KEY, sid); }

    let eventoId   = null;
    let sbOk       = true;
    let _syncing   = false;
    let _syncTimer = null;
    let localRevision = 0;
    let savePending = false;

    async function getEventoId() {
        if (eventoId) return eventoId;
        const r = await fetch(SUPABASE_URL + '/rest/v1/eventos?slug=eq.' + EVENTO_SLUG + '&select=id&limit=1', { headers: SB_H });
        const rows = await r.json();
        eventoId = rows[0] ? rows[0].id : null;
        return eventoId;
    }

    // Sync selections snapshot to Supabase (single row, foto_index=0, datos=full object)
    async function sbSync(sels) {
        if (!sbOk) return;
        try {
            const eid = await getEventoId();
            if (!eid) return;
            const entries = Object.entries(sels).filter(function(e) {
                var s = e[1];
                return s && ((s.categories && s.categories.length) || s.notes);
            });

            // Store as individual rows keyed by filename index, plus full snapshot in datos
            var snapshot = {};
            entries.forEach(function(e) { snapshot[e[0]] = e[1]; });
            var _clockKey = SB_KEY + '_clock';
            var _clock = 0;
            try { _clock = Number(localStorage.getItem(_clockKey) || '0'); } catch(e) {}
            _clock++;
            try { localStorage.setItem(_clockKey, String(_clock)); } catch(e) {}
            snapshot._sync = { clock: _clock, sid: sid, updatedAt: new Date().toISOString() };
            const result = await fetch(SUPABASE_URL + '/rest/v1/selecciones?on_conflict=evento_id,foto_index', {
                method: 'POST',
                headers: Object.assign({}, SB_H, { 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
                body: JSON.stringify([{
                    evento_id: eid,
                    session_id: sid,
                    foto_index: 0,
                    impresion: false,
                    invitacion: false,
                    descartada: false,
                    ampliacion: false,
                    datos: snapshot,
                    code_version: 6
                }])
            });
            if (!result.ok) throw new Error('No se pudo guardar la selección');
        } catch(e) { sbOk = false; throw e; }
    }

    async function sbLoad(isPoll) {
        if (!sbOk || savePending) return;
        const revision = localRevision;
        try {
            const eid = await getEventoId();
            if (!eid) return;
            const r = await fetch(
                SUPABASE_URL + '/rest/v1/selecciones?evento_id=eq.' + eid + '&select=foto_index,datos',
                { headers: SB_H }
            );
            if (!r.ok) throw new Error('No se pudo cargar la selección');
            const rows = await r.json();
            if (revision !== localRevision || savePending) return;

            // Alinear el reloj local con el de Supabase (el trigger descarta clocks <= al guardado)
            var _remoteClock = 0;
            rows.forEach(function(row) {
                if (row.datos && row.datos._sync) _remoteClock = Math.max(_remoteClock, Number(row.datos._sync.clock || 0));
            });
            try {
                var _ck = SB_KEY + '_clock';
                if (_remoteClock > Number(localStorage.getItem(_ck) || '0')) localStorage.setItem(_ck, String(_remoteClock));
            } catch(e) {}

            // Merge all datos snapshots from Supabase
            var sb = {};
            rows.forEach(function(row) {
                if (row.datos && typeof row.datos === 'object') {
                    Object.assign(sb, row.datos);
                }
            });

            var merged;
            if (isPoll) {
                merged = sb;
            } else {
                var local = {};
                try { local = JSON.parse(localStorage.getItem(SB_KEY) || '{}'); } catch(e) {}
                merged = Object.assign({}, sb);
                Object.entries(local).forEach(function(e) {
                    var s = e[1];
                    if (s && ((s.categories && s.categories.length) || s.notes)) merged[e[0]] = s;
                });
            }

            _syncing = true;
            try {
                localStorage.setItem(SB_KEY, JSON.stringify(merged));
                selections = Object.fromEntries(Object.entries(merged).filter(function(e) { return e[1] && Array.isArray(e[1].categories); }));
                updateStats();
                renderGallery();
            } finally { _syncing = false; }

            if (!isPoll) {
                if (Object.keys(merged).length) sbSync(merged).catch(function(){});
                sbRegistrarVisita();
                mostrarBanner(merged);
            }
        } catch(e) { sbOk = false; }
    }

    async function sbRegistrarVisita() {
        try {
            const eid = await getEventoId();
            if (!eid) return;
            await fetch(SUPABASE_URL + '/rest/v1/visitas', {
                method: 'POST',
                headers: Object.assign({}, SB_H, { 'Prefer': 'return=minimal' }),
                body: JSON.stringify({ evento_id: eid, pagina: 'selector', session_id: sid })
            });
        } catch(e) {}
    }

    function mostrarBanner(sels) {
        if (document.getElementById('banner-sin-sel')) return;
        if (Object.keys(sels).some(function(k) { var s = sels[k]; return s && s.categories && s.categories.length; })) return;
        var cfg = window.CONFIG || window.LIMITS || {};
        var fecha = cfg.fechaEvento || cfg.fecha;
        if (fecha && new Date(fecha) > new Date()) return;
        var banner = document.createElement('div');
        banner.id = 'banner-sin-sel';
        banner.style.cssText = 'background:#78350f;color:#fcd34d;text-align:center;padding:12px 20px;font-size:.88rem;position:sticky;top:0;z-index:200;line-height:1.5;';
        banner.innerHTML = '\uD83D\uDCF8 <strong>\u00a1Tus fotos est\u00e1n listas!</strong> A\u00fan no has seleccionado ninguna. \u00a1Empieza ahora! <button onclick="this.parentElement.remove()" style="margin-left:12px;background:transparent;border:1px solid #fcd34d;color:#fcd34d;padding:1px 8px;border-radius:4px;cursor:pointer;">\u00d7</button>';
        document.body.insertBefore(banner, document.body.firstChild);
    }

    // Explicit notification: Storage method overrides are not reliable in browsers.
    window.addEventListener('photo-selections-changed', function() {
        localRevision++;
        savePending = true;
        const revision = localRevision;
        clearTimeout(_syncTimer);
        _syncTimer = setTimeout(async function() {
            try {
                await sbSync(selections);
                if (revision === localRevision) savePending = false;
            } catch(e) { console.warn('Selección guardada localmente; sincronización pendiente.'); }
        }, 600);
    });

    document.addEventListener('DOMContentLoaded', function() {
        sbLoad(false);
        setInterval(function() {
            if (document.hidden) return;
            var open = window.modalOpen ||
                document.querySelector('.modal[style*="block"],.modal.active,.modal.show,#photoModal[style*="flex"],#photoModal[style*="block"]');
            if (!open) sbLoad(true);
        }, 120000); // Disk IO: antes 30 s y aun con pestana oculta
        document.addEventListener("visibilitychange", function() { if (!document.hidden) sbLoad(true); });
    });
})();
