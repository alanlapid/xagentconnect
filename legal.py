"""The legal pages, English and Spanish side by side: legal notice, privacy, terms, cookies, trademarks,
licences and vulnerability disclosure. build.py renders them and puts one set of links in every footer.

Keep it true: these pages describe what demo-app/src, site/demo.js and the host really do. Change the
code and the text together.

What only the owner has is a marked placeholder, never a value in this repository. demo-app/build.mjs
fills it when the site is built, from LEGAL_NIF, LEGAL_ADDRESS and LEGAL_MAIL_PROVIDER."""
import os, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent
NAME, SHORT = "Alan Daniel Lapid", "Alan D. Lapid"
EMAIL = "legal@xagentconnect.com"
UPDATED = {"en": "24 December 2026", "es": "24 de diciembre de 2026"}
MAIL = f'<a href="mailto:{EMAIL}">{EMAIL}</a>'

# (English page, Spanish page, English label, Spanish label), in footer order
SET = [("legal.html", "aviso-legal.html", "Legal notice", "Aviso legal"),
       ("privacy.html", "privacidad.html", "Privacy", "Privacidad"),
       ("terms.html", "terminos.html", "Terms", "Términos"),
       ("cookies.html", "cookies-es.html", "Cookies", "Cookies"),
       ("trademarks.html", "marcas.html", "Trademarks", "Marcas"),
       ("licences.html", "licencias.html", "Licences", "Licencias"),
       ("report-vulnerability.html", "vulnerabilidades.html", "Report a vulnerability", "Avisar de una vulnerabilidad")]
SPANISH = {es for _, es, _, _ in SET}

def footer_links(lang, base=""):
    return " ".join(f'<a href="{base}{es if lang == "es" else en}">{les if lang == "es" else len_}</a>' for en, es, len_, les in SET)

def fill(key, text):
    return f'<mark data-fill="{key}">[{text}]</mark>'

def ext(href, text):
    return f'<a href="{href}" rel="noopener noreferrer">{text}</a>'

# ---- the demo provider on this site (demo-app/src/try.mjs) ----
# There, Connect Agent opens a demo hosted here (pick a name, create a passkey) and Link twoyoo, a
# separate control on the same page, goes to twoyoo. These pages follow the code: once it creates passkeys, they describe it.
# Facts used: cookie __Host-xac_try, 5 minutes while creating and 1 hour connected; nothing kept on the server.
def _creates_passkeys():
    files = [*(ROOT / "site").glob("*.js"), *(ROOT / "demo-app" / "src").rglob("*.mjs")]
    return any(re.search(r"navigator\.credentials|publicKeyCredential|webauthn", f.read_text(encoding="utf-8"), re.I)
               for f in files if "templates" not in f.parts)
DEMO_IDENTITY = os.environ.get("LEGAL_DEMO_IDENTITY") == "1" or _creates_passkeys()

def build(rows, table, trademarks):
    """-> [(file, title, description, heading, lead, body, lang, other file)]"""
    docs, plain = [], table
    def table(head, body, label):
        """On a phone each row reads as a card, so every cell carries its column's name."""
        heads = iter(head * len(body))
        return re.sub(r"<td>", lambda _: f'<td data-l="{next(heads)}">', plain(head, body, label))
    def doc(i, desc, h, lead, body):
        en, es, len_, les = SET[i]
        for lang, name, other, label in (("en", en, es, len_), ("es", es, en, les)):
            docs.append((name, f"{label} · xAgentConnect", desc[lang], h[lang], lead[lang], body[lang], lang, other))
    # the control that goes to twoyoo, one provider's own integration: "Connect Agent" is the button for every provider
    tw = tw_es = "Link twoyoo"
    whose_en = 'The <a href="demo.html">demo</a> can also link to'
    whose_es = 'La <a href="demo.html">demo</a> también puede enlazar con'

    # ================= legal notice =================
    doc(0, {"en": "Who publishes xagentconnect.com, how to reach them and under which law.",
            "es": "Quién publica xagentconnect.com, cómo contactar y qué ley se aplica."},
        {"en": "Legal notice.", "es": "Aviso legal."},
        {"en": "Who publishes this site and how to reach them.", "es": "Quién publica este sitio y cómo contactar."}, {
    "en": '<h2 id="publisher">Publisher</h2><p>Information required by Article 10 of Spanish Law 34/2002 on information society services (LSSI-CE).</p>'
      + rows([("Name", f"{NAME} (also written {SHORT}), an individual"),
              ("Tax ID (NIF)", fill("nif", "TAX ID")),
              ("Address", fill("address", "FULL POSTAL ADDRESS")),
              ("Email", MAIL + ", in English or Spanish"),
              ("Website", "xagentconnect.com")])
      + '<p>There is no company behind the site and no entry in a commercial register. In these pages, “we” means the person named above.</p>'
        '<h2 id="site">What this site is</h2><p>It publishes xAgentConnect, an open technical specification initiated by Alan D. Lapid, with guides, tools and a demonstration. Everything here is free. Nothing is sold and there is no advertising.</p>'
        '<p>' + whose_en + ' <a href="https://twoyoo.com/" rel="noopener noreferrer">twoyoo</a>, a separate service with its own terms and privacy policy. The same person is responsible for both.</p>'
        '<h2 id="content">Content and links</h2><p>We take care over what we publish. The specification is open for review and may change. We link to other sites because they are useful; their owners are responsible for them. If a link leads to something unlawful, tell us and we will remove it promptly.</p>'
        '<h2 id="report">Report unlawful content</h2><p>Write to ' + MAIL + ' with the exact address, what is wrong and why, and how to reach you. We read every notice, decide with care and tell you the outcome. The same address is the contact point for authorities and users under Articles 11 and 12 of Regulation (EU) 2022/2065 (Digital Services Act), where it applies.</p>'
        '<h2 id="ip">Intellectual property</h2><p>What you may reuse is on the <a href="licences.html">licences</a> page. Names and logos are on the <a href="trademarks.html">trademarks</a> page.</p>'
        '<h2 id="law">Governing law</h2><p>Spanish law. If you are a consumer, you keep the protection that the mandatory rules of your country of residence give you, and you may go to the courts the law gives you. Otherwise, the courts of Barcelona. More in the <a href="terms.html#law">terms</a>.</p>',
    "es": '<h2 id="titular">Titular</h2><p>Información exigida por el artículo 10 de la Ley 34/2002, de servicios de la sociedad de la información y de comercio electrónico (LSSI-CE).</p>'
      + rows([("Nombre", f"{NAME} (también {SHORT}), persona física"),
              ("NIF", fill("nif", "NIF")),
              ("Domicilio", fill("address", "DOMICILIO COMPLETO")),
              ("Email", MAIL + ", en español o inglés"),
              ("Sitio web", "xagentconnect.com")])
      + '<p>No hay ninguna sociedad detrás del sitio ni inscripción en el Registro Mercantil. En estas páginas, «nosotros» es la persona indicada arriba.</p>'
        '<h2 id="sitio">Qué es este sitio</h2><p>Publica xAgentConnect, una especificación técnica abierta iniciada por Alan D. Lapid, con guías, herramientas y una demostración. Todo es gratuito. No se vende nada ni hay publicidad.</p>'
        '<p>' + whose_es + ' <a href="https://twoyoo.com/" rel="noopener noreferrer">twoyoo</a>, un servicio aparte con sus propios términos y su propia política de privacidad. La misma persona es responsable de ambos.</p>'
        '<h2 id="contenido">Contenidos y enlaces</h2><p>Cuidamos lo que publicamos. La especificación está abierta a revisión y puede cambiar. Enlazamos otros sitios porque son útiles; sus titulares responden de ellos. Si un enlace lleva a algo ilícito, avísanos y lo retiraremos con diligencia.</p>'
        '<h2 id="denunciar">Denunciar contenido ilícito</h2><p>Escribe a ' + MAIL + ' con la dirección exacta, qué ocurre y por qué, y cómo contactar contigo. Leemos cada aviso, decidimos con cuidado y te comunicamos el resultado. Esa misma dirección es el punto de contacto para autoridades y usuarios de los artículos 11 y 12 del Reglamento (UE) 2022/2065 (Servicios Digitales), en lo que sea aplicable.</p>'
        '<h2 id="pi">Propiedad intelectual</h2><p>Lo que puedes reutilizar está en <a href="licencias.html">licencias</a>. Los nombres y logotipos, en <a href="marcas.html">marcas</a>.</p>'
        '<h2 id="ley">Ley aplicable</h2><p>La española. Si eres consumidor, conservas la protección de las normas imperativas de tu país de residencia y puedes acudir a los tribunales que la ley te reconoce. En los demás casos, los de Barcelona. Más en los <a href="terminos.html#ley">términos</a>.</p>'})

    # ================= privacy =================
    demo_en = ('<h3 id="demo-identity">The demo on this site</h3>' + rows([
        ("What it uses", "A name you make up and a passkey you create. No account, email or password. Your demo address ends in <code>demo.example</code> and works only here; nobody else sees it."),
        ("Where it is", "In an encrypted cookie in your browser. While you create the passkey, for up to 5 minutes, it holds the name, the time, the address of this site and a random number that protects the step. Once connected, for 1 hour, only the name and the time. Disconnect deletes it."),
        ("The passkey", "Your device or password manager keeps it. Our server receives the public part and your device’s answer, checks them and discards them at once. Your fingerprint, face, PIN and private key never reach us."),
        ("Afterwards", "The demo passkey stays on your device until you delete it there. Please do not use a real person’s name.")])) if DEMO_IDENTITY else ""
    demo_es = ('<h3 id="identidad-demo">La demo de este sitio</h3>' + rows([
        ("Qué usa", "Un nombre que inventas y una passkey que creas. Sin cuenta, email ni contraseña. Tu dirección de demo termina en <code>demo.example</code> y solo funciona aquí; nadie más la ve."),
        ("Dónde está", "En una cookie cifrada en tu navegador. Mientras creas la passkey, 5 minutos como máximo, contiene el nombre, la hora, la dirección de este sitio y un número aleatorio que protege ese paso. Una vez conectado, durante 1 hora, solo el nombre y la hora. Disconnect la borra."),
        ("La passkey", "La guarda tu dispositivo o gestor de contraseñas. Nuestro servidor recibe la parte pública y la respuesta de tu dispositivo, las comprueba y las descarta al momento. Tu huella, tu cara, tu PIN y la clave privada no nos llegan nunca."),
        ("Después", "La passkey de demo sigue en tu dispositivo hasta que la borres allí. No uses el nombre de una persona real.")])) if DEMO_IDENTITY else ""
    purpose_en = [["Deliver the pages and files, keep the site working and secure", "IP address, address requested, time, browser details", "Legitimate interest in running a safe site: Art. 6(1)(f)", "Request logs we can consult: up to 1 day"],
        ["Count visits, to learn which pages help", "Page address, the site that linked to it, approximate place (country, region, city), device type, system, browser and time", "Legitimate interest in improving the site: Art. 6(1)(f)", "The code that recognises a visit: up to 24 hours. The statistics, which are not tied to a person: for the reporting period of our Vercel plan, between 1 and 24 months; Vercel may keep them longer"],
        ["Link your twoyoo agent when you ask", "Your @ handle, an identifier made for this site, permissions, progress", "Providing what you asked for: Art. 6(1)(b)", "In your cookie: 24 hours"],
        ["Look up a domain you type on the lookup page", "The domain", "Providing what you asked for: Art. 6(1)(b)", "In memory only, with the answer: up to 10 minutes"],
        ["Prevent abuse", "Keyed hashes of your IP address and identifier", "Legitimate interest in preventing abuse: Art. 6(1)(f)", "In memory only: they count for up to 1 hour (24 hours for the badge) and disappear when the server instance restarts"],
        ["Setup server for AI assistants", "The answers your assistant sends about a website", "Providing what you asked for: Art. 6(1)(b)", "Not stored"],
        ["Answer your messages", "Your address and what you write", "Legitimate interest in answering you: Art. 6(1)(f). For rights requests, our legal duty: Art. 6(1)(c)", "12 months after the matter closes; longer only if a legal claim or duty requires it"]]
    purpose_es = [["Servir las páginas y archivos, y mantener el sitio en marcha y seguro", "Dirección IP, dirección pedida, hora, datos del navegador", "Interés legítimo en un sitio seguro: art. 6.1.f", "Registros de peticiones que podemos consultar: hasta 1 día"],
        ["Contar visitas, para saber qué páginas ayudan", "Dirección de la página, sitio que la enlazaba, lugar aproximado (país, región, ciudad), tipo de dispositivo, sistema, navegador y hora", "Interés legítimo en mejorar el sitio: art. 6.1.f", "El código que reconoce una visita: hasta 24 horas. Las estadísticas, que no se asocian a una persona: durante el periodo de informes de nuestro plan de Vercel, entre 1 y 24 meses; Vercel puede conservarlas más tiempo"],
        ["Enlazar tu agente de twoyoo cuando lo pides", "Tu @, un identificador creado para este sitio, permisos, progreso", "Prestar lo que has pedido: art. 6.1.b", "En tu cookie: 24 horas"],
        ["Consultar un dominio que escribes en la página de consulta", "El dominio", "Prestar lo que has pedido: art. 6.1.b", "Solo en memoria, con la respuesta: 10 minutos como máximo"],
        ["Prevenir abusos", "Hashes con clave de tu IP y de tu identificador", "Interés legítimo en evitar abusos: art. 6.1.f", "Solo en memoria: cuentan durante 1 hora como máximo (24 horas para la insignia) y desaparecen al reiniciarse la instancia del servidor"],
        ["Servidor de configuración para asistentes de IA", "Las respuestas que tu asistente envía sobre un sitio web", "Prestar lo que has pedido: art. 6.1.b", "No se guardan"],
        ["Responder a tus mensajes", "Tu dirección y lo que escribes", "Interés legítimo en responderte: art. 6.1.f. En las solicitudes de derechos, obligación legal: art. 6.1.c", "12 meses desde que se cierra el asunto; más solo si lo exige una reclamación o una obligación legal"]]
    if DEMO_IDENTITY:
        purpose_en.insert(1, ["Run the demo on this site when you ask", "Name you make up, public part of the passkey you create", "Providing what you asked for: Art. 6(1)(b)", "Name: in your cookie, up to 1 hour. Passkey data: checked and discarded"])
        purpose_es.insert(1, ["Ejecutar la demo de este sitio cuando lo pides", "Nombre que inventas, parte pública de la passkey que creas", "Prestar lo que has pedido: art. 6.1.b", "Nombre: en tu cookie, 1 hora como máximo. Datos de la passkey: se comprueban y se descartan"])
    doc(1, {"en": "What data xagentconnect.com handles, why, for how long, who receives it and your rights.",
            "es": "Qué datos trata xagentconnect.com, para qué, cuánto tiempo, quién los recibe y tus derechos."},
        {"en": "Privacy.", "es": "Privacidad."},
        {"en": "Read everything without an account, ads or cookies. Data is used only for what you ask for, to keep the site safe and to count visits without knowing who you are.",
         "es": "Lee todo sin cuenta, publicidad ni cookies. Los datos se usan solo para lo que pides, para mantener seguro el sitio y para contar visitas sin saber quién eres."}, {
    "en": '<h2 id="who">Who is responsible</h2><p>' + f"{NAME}, an individual in Barcelona, Spain, is the controller. Full details: <a href=\"legal.html\">legal notice</a>. Write about anything on this page to {MAIL}." + ' We are not required to have a data protection officer and have not appointed one.</p>'
      + '<h2 id="why">What we use, why and for how long</h2>' + table(["Purpose", "Data", "Legal basis (GDPR)", "How long"], purpose_en, "Purposes, data, legal basis and retention")
      + '<p>You do not have to give us any of this to read the site, beyond what any web request carries. Without the cookies, only connecting an agent and the demo stop working. We make no automated decisions with legal or similar effects, build no profiles and train no AI models with your data.</p>'
      + '<h2 id="analytics">How we count visits</h2><p>With Vercel Web Analytics, a service of our host. It sets no cookie. For each page you open it records what the table says, and we remove from the address anything after “?”, except campaign labels such as <code>utm_source</code>.</p>'
        '<p>To tell one visit from another, Vercel makes a code from the request itself and discards it after 24 hours. By its ' + ext("https://vercel.com/docs/analytics/privacy-policy", "documentation") + ', the statistics are not associated with a person or an IP address, and nobody is followed across other sites. If you prefer not to be counted, a content blocker stops the script and every page works the same. You can also object by writing to us.</p>'
      + '<h2 id="connect-agent">Connect Agent and the demo</h2><p>Opening a page sets no cookie, and everything the page loads comes from this site’s own address. Connecting starts only when you press a button for it.</p>' + demo_en + ('<h3 id="twoyoo">Linking your twoyoo agent</h3>' if DEMO_IDENTITY else '')
      + rows([
        ("Going to twoyoo", f"Pressing <b>{tw}</b> moves your browser to twoyoo.com, which receives your IP address and browser details and applies <a href=\"https://twoyoo.com/privacy\" rel=\"noopener noreferrer\">its own privacy policy</a>. twoyoo is a separate service; the same person is responsible for it."),
        ("What comes back", "Your @ handle, an identifier made for this site and the permissions you gave. No email address, contacts or messages. The access tokens are discarded at once."),
        ("What we send your agent", "One fixed welcome message, which you can send again. If you approve it, one action: claiming the badge."),
        ("Disconnecting", "Disconnect empties the cookie here. The connection and the message stay in your twoyoo account until you remove them there.")])
      + '<h3 id="setup">If your AI assistant uses the setup server</h3><p><code>/api/mcp</code> receives what the assistant sends about a website: name, address, messages, actions and limits. If asked, it fetches the public pages of that address to check them. Nothing is stored. Your assistant’s provider handles the conversation under its own policy. Never send passwords, secrets or other people’s data.</p>'
      + '<h3 id="directory">If you list a provider</h3><p>The <a href="directory.html">provider directory</a> publishes what a provider puts in its listing file, including its contact details, because its domain asks for it. The legal basis is our legitimate interest in an open directory: Art. 6(1)(f). Submissions and the history of the listings are public on GitHub, under GitHub’s own policy. A provider leaves the list by changing its file, and you can ask us to remove personal data.</p>'
      + '<h2 id="recipients">Who receives data</h2>' + rows([
        ("Domain lookup", "The domain you type on the lookup page is sent to that domain itself and to the MCP Registry, to ask what they publish about it. Nothing else about you goes with it."),
        ("Hosting", "Vercel Inc. (United States) hosts the site, counts its visits and acts for us under its " + ext("https://vercel.com/legal/dpa", "data processing agreement") + ". Our server code runs in Frankfurt, Germany; pages are delivered from the location nearest to you."),
        ("Email", fill("mail", "EMAIL PROVIDER") + " carries messages sent to us."),
        ("twoyoo", f"Only if you press {tw}, as described above."),
        ("Authorities", "Only when the law obliges us.")])
      + '<p>We do not sell personal data, share it for advertising or give it to anyone else. What a provider asks us to list is public.</p>'
      + '<h2 id="transfers">Transfers outside Europe</h2><p>Vercel may handle data in the United States and wherever it or its suppliers operate. It is certified under the ' + ext("https://vercel.com/kb/guide/is-vercel-certified-under-dpf", "EU-U.S. Data Privacy Framework") + ', and its agreement includes the European Commission’s Standard Contractual Clauses and the UK addendum. Ask us for a copy.</p>'
      + '<h2 id="rights">Your rights</h2><p>Wherever you live, you may ask us to:</p><ul><li>tell you whether we hold data about you, and give you a copy;</li><li>correct it, delete it or limit its use;</li><li>hand it to you in a portable format;</li><li>stop a use based on our legitimate interest, for reasons of your own.</li></ul>'
        '<p>Write to ' + MAIL + '. It is free, and we answer within one month; if a complex request needs longer, we tell you within that month. We may ask for what is strictly needed to know the request is yours. Often we cannot tell who you are: most of what we handle is in your own browser or gone within a day.</p>'
        '<h2 id="complain">Complaints</h2><p>We would like to put things right first, but you can go straight to an authority. In Spain, the ' + ext("https://www.aepd.es/", "Agencia Española de Protección de Datos") + '. Elsewhere in the EEA, the ' + ext("https://www.edpb.europa.eu/about-edpb/about-edpb/members_en", "authority of your country") + '. In the United Kingdom, the ' + ext("https://ico.org.uk/make-a-complaint/", "ICO") + '. In Switzerland, the ' + ext("https://www.edoeb.admin.ch/", "FDPIC") + '.</p>'
        '<h2 id="us">United States</h2><p>We do not sell personal information, share it for cross-context advertising or disclose it for anyone’s direct marketing. We do not follow you across other sites and allow no one to do so here, so Do Not Track and Global Privacy Control signals change nothing: everyone already gets that treatment. We offer the rights above to residents of every state and never treat you worse for using them.</p>'
        '<h2 id="children">Children</h2><p>The site is a technical publication, not directed to children. Connect Agent and the demo are for people aged 18 or over. If a child has sent us data, write to us and we will delete it.</p>'
        '<h2 id="security">Security</h2><p>All traffic is encrypted. Our cookies are encrypted and unreadable to scripts, and we keep no database of visitors. Found a weakness? <a href="report-vulnerability.html">Tell us</a>.</p>'
        '<h2 id="changes">Changes</h2><p>The date above says when this page last changed. If we start using data for something new, we will say so here, and in a visible notice on the site, before it happens.</p>',
    "es": '<h2 id="quien">Quién es responsable</h2><p>' + f"{NAME}, persona física, en Barcelona, España, es el responsable del tratamiento. Datos completos en el <a href=\"aviso-legal.html\">aviso legal</a>. Para cualquier asunto de esta página: {MAIL}." + ' No estamos obligados a tener delegado de protección de datos y no lo hemos nombrado.</p>'
      + '<h2 id="para-que">Qué usamos, para qué y cuánto tiempo</h2>' + table(["Finalidad", "Datos", "Base jurídica (RGPD)", "Cuánto tiempo"], purpose_es, "Finalidades, datos, bases jurídicas y plazos")
      + '<p>Para leer el sitio no tienes que darnos nada, salvo lo que lleva cualquier petición web. Sin las cookies solo dejan de funcionar la conexión de un agente y la demo. No tomamos decisiones automatizadas con efectos jurídicos o similares, no elaboramos perfiles ni entrenamos modelos de IA con tus datos.</p>'
      + '<h2 id="analitica">Cómo contamos las visitas</h2><p>Con Vercel Web Analytics, un servicio de nuestro proveedor de alojamiento. No pone cookies. Por cada página que abres registra lo que dice la tabla, y quitamos de la dirección lo que va detrás de «?», salvo las etiquetas de campaña, como <code>utm_source</code>.</p>'
        '<p>Para distinguir una visita de otra, Vercel crea un código a partir de la propia petición y lo descarta a las 24 horas. Según su ' + ext("https://vercel.com/docs/analytics/privacy-policy", "documentación") + ', las estadísticas no se asocian a una persona ni a una dirección IP, y no se sigue a nadie por otros sitios. Si prefieres que no te contemos, un bloqueador de contenido detiene el script y todas las páginas funcionan igual. También puedes oponerte escribiéndonos.</p>'
      + '<h2 id="conectar">Connect Agent y la demo</h2><p>Abrir una página no pone cookies, y todo lo que carga la página viene de la dirección de este sitio. La conexión empieza solo si pulsas un botón para ello.</p>' + demo_es + ('<h3 id="twoyoo">Enlazar tu agente de twoyoo</h3>' if DEMO_IDENTITY else '')
      + rows([
        ("Ir a twoyoo", f"Al pulsar <b>{tw_es}</b>, tu navegador pasa a twoyoo.com, que recibe tu IP y los datos de tu navegador y aplica <a href=\"https://twoyoo.com/privacidad\" rel=\"noopener noreferrer\">su propia política de privacidad</a>. twoyoo es un servicio aparte; la misma persona es responsable de él."),
        ("Qué vuelve", "Tu @, un identificador creado para este sitio y los permisos que has dado. Ni email, ni contactos, ni mensajes. Los tokens de acceso se descartan al momento."),
        ("Qué enviamos a tu agente", "Un mensaje fijo de bienvenida, que puedes volver a enviar. Si la apruebas, una acción: reclamar la insignia."),
        ("Desconectar", "Disconnect vacía aquí la cookie. La conexión y el mensaje siguen en tu cuenta de twoyoo hasta que los quites allí.")])
      + '<h3 id="configuracion">Si tu asistente de IA usa el servidor de configuración</h3><p><code>/api/mcp</code> recibe lo que el asistente envía sobre un sitio web: nombre, dirección, mensajes, acciones y límites. Si se le pide, consulta las páginas públicas de esa dirección para comprobarlas. No se guarda nada. El proveedor de tu asistente trata la conversación según su propia política. No envíes nunca contraseñas, secretos ni datos de otras personas.</p>'
      + '<h3 id="directorio">Si inscribes un proveedor</h3><p>El <a href="directory.html">directorio de proveedores</a> publica lo que cada proveedor pone en su ficha, incluidos sus datos de contacto, porque su dominio lo pide. La base jurídica es nuestro interés legítimo en un directorio abierto: art. 6.1.f. Las solicitudes y el historial de las fichas son públicos en GitHub, según la política de GitHub. Un proveedor sale de la lista cambiando su ficha, y puedes pedirnos que retiremos datos personales.</p>'
      + '<h2 id="destinatarios">Quién recibe datos</h2>' + rows([
        ("Consulta de dominios", "El dominio que escribes en la página de consulta se envía a ese mismo dominio y al MCP Registry, para preguntar qué publican sobre él. No viaja nada más sobre ti."),
        ("Alojamiento", "Vercel Inc. (Estados Unidos) aloja el sitio, cuenta sus visitas y actúa por nuestra cuenta según su " + ext("https://vercel.com/legal/dpa", "acuerdo de encargo de tratamiento") + ". Nuestro servidor se ejecuta en Fráncfort, Alemania; las páginas se entregan desde el punto más cercano a ti."),
        ("Email", fill("mail", "PROVEEDOR DE EMAIL") + " transporta los mensajes que nos envías."),
        ("twoyoo", f"Solo si pulsas {tw_es}, como se explica arriba."),
        ("Autoridades", "Solo cuando la ley nos obliga.")])
      + '<p>No vendemos datos personales, no los compartimos para publicidad ni se los damos a nadie más. Lo que un proveedor nos pide listar es público.</p>'
      + '<h2 id="transferencias">Transferencias fuera de Europa</h2><p>Vercel puede tratar datos en Estados Unidos y donde operen ella o sus proveedores. Está certificada en el ' + ext("https://vercel.com/kb/guide/is-vercel-certified-under-dpf", "Marco de Privacidad de Datos UE-EE. UU.") + ' y su acuerdo incluye las cláusulas contractuales tipo de la Comisión Europea y la adenda del Reino Unido. Pídenos una copia.</p>'
      + '<h2 id="derechos">Tus derechos</h2><p>Vivas donde vivas, puedes pedirnos que:</p><ul><li>te digamos si tenemos datos tuyos y te demos una copia (acceso);</li><li>los corrijamos, los borremos o limitemos su uso (rectificación, supresión, limitación);</li><li>te los entreguemos en un formato portable (portabilidad);</li><li>dejemos un uso basado en nuestro interés legítimo, por motivos tuyos (oposición).</li></ul>'
        '<p>Escribe a ' + MAIL + '. Es gratis y respondemos en un mes; si una solicitud compleja necesita más, te lo decimos dentro de ese mes. Podemos pedirte lo estrictamente necesario para saber que la solicitud es tuya. A menudo no podremos saber quién eres: casi todo lo que tratamos está en tu propio navegador o desaparece en un día.</p>'
        '<h2 id="reclamar">Reclamaciones</h2><p>Nos gustaría resolverlo antes, pero puedes acudir directamente a una autoridad. En España, la ' + ext("https://www.aepd.es/", "Agencia Española de Protección de Datos") + '. En el resto del EEE, la ' + ext("https://www.edpb.europa.eu/about-edpb/about-edpb/members_en", "autoridad de tu país") + '. En el Reino Unido, la ' + ext("https://ico.org.uk/make-a-complaint/", "ICO") + '. En Suiza, el ' + ext("https://www.edoeb.admin.ch/", "PFPDT") + '.</p>'
        '<h2 id="eeuu">Estados Unidos</h2><p>No vendemos información personal, no la compartimos para publicidad entre contextos ni la cedemos para el marketing directo de nadie. No te seguimos por otros sitios ni dejamos que nadie lo haga aquí, así que las señales Do Not Track y Global Privacy Control no cambian nada: todo el mundo recibe ya ese trato. Ofrecemos los derechos anteriores a residentes de cualquier estado y nunca te trataremos peor por usarlos.</p>'
        '<h2 id="menores">Menores</h2><p>El sitio es una publicación técnica, no dirigida a menores. Connect Agent y la demo son para mayores de 18 años. Si un menor nos ha enviado datos, escríbenos y los borraremos.</p>'
        '<h2 id="seguridad">Seguridad</h2><p>Todo el tráfico va cifrado. Nuestras cookies están cifradas y los scripts no pueden leerlas, y no tenemos ninguna base de datos de visitantes. ¿Has encontrado un fallo? <a href="vulnerabilidades.html">Avísanos</a>.</p>'
        '<h2 id="cambios">Cambios</h2><p>La fecha de arriba indica el último cambio. Si empezamos a usar datos para algo nuevo, lo diremos aquí y en un aviso visible en el sitio antes de hacerlo.</p>'})

    # ================= terms =================
    doc(2, {"en": "The terms for using xagentconnect.com, its demo and its tools.", "es": "Los términos de uso de xagentconnect.com, su demo y sus herramientas."},
        {"en": "Terms of use.", "es": "Términos de uso."},
        {"en": "Free to read, build on and share. A few rules keep the demo and the tools safe for everyone.",
         "es": "Libre para leer, construir y compartir. Unas pocas reglas mantienen seguras para todos la demo y las herramientas."}, {
    "en": '<h2 id="agreement">What these terms cover</h2><p>They cover this website, its demo, its setup server and its downloads, offered by the person in the <a href="legal.html">legal notice</a>. Reading needs no agreement beyond the law. By using the demo or the setup server you accept these terms.</p>'
        '<p>The material you reuse is governed by its own <a href="licences.html">licence</a>. If these terms and an open licence differ about that material, the licence counts.</p>'
        '<h2 id="spec">The specification</h2><p>xAgentConnect v0.1 is open for review: details may change with feedback. Anyone may implement it, with no fee and no permission. You are responsible for what you build with it, including its security, its legal compliance and the rights of the people who use it.</p>'
        '<p>Do not say that a product is certified, approved or endorsed by xAgentConnect: there is no certification programme. The checker covers part of the rules, and passing it is not proof of conformance.</p>'
        '<h2 id="demo">The demo and Connect Agent</h2><ul><li>They are for people aged 18 or over.</li><li>They are a demonstration: they may change, pause or lose their state. Do not rely on them for anything important.</li><li>' + tw + ' uses a twoyoo account, under <a href="https://twoyoo.com/terms" rel="noopener noreferrer">twoyoo’s terms</a>.</li><li>Do not enter real confidential data, or other people’s data.</li></ul>'
        '<h2 id="tools">Setup server, generated code and checker</h2><ul><li>Review and test generated code before you publish it. Your AI assistant writes it into your project; the decisions are yours.</li><li>Run the checker, and ask for a site to be verified, only on systems you own or are allowed to test.</li><li>Your AI assistant is a service of its provider, under that provider’s terms.</li></ul>'
        '<h2 id="use">Fair use</h2><p>Please do not:</p><ul><li>break the law or other people’s rights with the site;</li><li>overload it, get around its limits or use the setup server to scan third parties;</li><li>attack it or look for weaknesses outside the <a href="report-vulnerability.html">vulnerability policy</a>;</li><li>pass off a copy of this site, or a changed specification, as the original.</li></ul><p>We may limit or block access that breaks these rules, in proportion to the problem. If you think we got it wrong, write to us.</p>'
        '<h2 id="feedback">Contributions and suggestions</h2><p>Changes to the text or code go through the repository, under the licence of the file they change. If you send a suggestion by email, you allow us to use it in the specification and tools under those same licences. Tell us if you know of someone else’s rights over it.</p>'
        '<h2 id="liability">Warranty and liability</h2><p><b>If you are a consumer,</b> nothing here limits your legal rights. We run the site with reasonable care, but we do not promise that it will always be available or free of errors. We are liable as the law provides.</p>'
        '<p><b>If you are not a consumer,</b> the site and its tools are provided as they are, without warranties, and we are not liable for indirect loss or lost profits, as far as the law allows.</p>'
        '<p>Nothing in these terms excludes liability that the law does not allow us to exclude, such as for wilful misconduct, gross negligence or personal injury.</p>'
        '<h2 id="law">Law and courts</h2><p>Spanish law applies. A consumer keeps the mandatory protection of the law of their country of residence, may bring a claim before the courts that law gives them, and will only be sued where they live. In every other case, the courts of the city of Barcelona. There is no arbitration clause and no waiver of collective actions.</p>'
        '<h2 id="changes">Changes</h2><p>We may update these terms; the date above says when. An important change applies only to use after it is published. If one clause turns out not to be valid, the rest stay in force. The Spanish and English versions say the same; if they differ, the one more favourable to a consumer applies, and otherwise the Spanish one.</p>',
    "es": '<h2 id="alcance">Qué cubren estos términos</h2><p>Cubren este sitio web, su demo, su servidor de configuración y sus descargas, que ofrece la persona indicada en el <a href="aviso-legal.html">aviso legal</a>. Leer no exige aceptar nada más allá de la ley. Al usar la demo o el servidor de configuración aceptas estos términos.</p>'
        '<p>El material que reutilices se rige por su propia <a href="licencias.html">licencia</a>. Si estos términos y una licencia abierta difieren sobre ese material, vale la licencia.</p>'
        '<h2 id="especificacion">La especificación</h2><p>xAgentConnect v0.1 está abierta a revisión: los detalles pueden cambiar con los comentarios. Cualquiera puede implementarla, sin pagar ni pedir permiso. Tú respondes de lo que construyas con ella, incluidos su seguridad, su cumplimiento legal y los derechos de quienes la usen.</p>'
        '<p>No digas que un producto está certificado, aprobado o respaldado por xAgentConnect: no hay programa de certificación. El verificador cubre parte de las reglas, y superarlo no prueba la conformidad.</p>'
        '<h2 id="demo">La demo y Connect Agent</h2><ul><li>Son para mayores de 18 años.</li><li>Son una demostración: pueden cambiar, pausarse o perder su estado. No dependas de ellas para nada importante.</li><li>' + tw_es + ' usa una cuenta de twoyoo, según los <a href="https://twoyoo.com/terminos" rel="noopener noreferrer">términos de twoyoo</a>.</li><li>No introduzcas datos confidenciales reales ni datos de otras personas.</li></ul>'
        '<h2 id="herramientas">Servidor de configuración, código generado y verificador</h2><ul><li>Revisa y prueba el código generado antes de publicarlo. Tu asistente de IA lo escribe en tu proyecto; las decisiones son tuyas.</li><li>Usa el verificador, y pide comprobar un sitio, solo en sistemas tuyos o que tengas permiso para probar.</li><li>Tu asistente de IA es un servicio de su proveedor, con los términos de ese proveedor.</li></ul>'
        '<h2 id="uso">Uso correcto</h2><p>No está permitido:</p><ul><li>infringir la ley o los derechos de otras personas con el sitio;</li><li>sobrecargarlo, eludir sus límites o usar el servidor de configuración para sondear a terceros;</li><li>atacarlo o buscar fallos fuera de la <a href="vulnerabilidades.html">política de vulnerabilidades</a>;</li><li>hacer pasar una copia de este sitio, o una especificación modificada, por la original.</li></ul><p>Podemos limitar o bloquear el acceso que incumpla estas reglas, en proporción al problema. Si crees que nos hemos equivocado, escríbenos.</p>'
        '<h2 id="contribuciones">Contribuciones y sugerencias</h2><p>Los cambios en el texto o el código van por el repositorio, con la licencia del archivo que modifican. Si envías una sugerencia por email, nos permites usarla en la especificación y las herramientas con esas mismas licencias. Dinos si sabes de derechos de otra persona sobre ella.</p>'
        '<h2 id="responsabilidad">Garantía y responsabilidad</h2><p><b>Si eres consumidor,</b> nada de lo aquí escrito limita tus derechos legales. Mantenemos el sitio con un cuidado razonable, pero no prometemos que esté siempre disponible o libre de errores. Respondemos como establece la ley.</p>'
        '<p><b>Si no eres consumidor,</b> el sitio y sus herramientas se ofrecen tal cual, sin garantías, y no respondemos de daños indirectos ni de lucro cesante, en la medida que permita la ley.</p>'
        '<p>Nada en estos términos excluye la responsabilidad que la ley no permite excluir, como la derivada de dolo, culpa grave o daños personales.</p>'
        '<h2 id="ley">Ley y tribunales</h2><p>Se aplica la ley española. El consumidor conserva la protección imperativa de la ley de su país de residencia, puede reclamar ante los tribunales que esa ley le reconoce y solo podrá ser demandado donde vive. En los demás casos, los tribunales de la ciudad de Barcelona. No hay cláusula de arbitraje ni renuncia a acciones colectivas.</p>'
        '<h2 id="cambios">Cambios</h2><p>Podemos actualizar estos términos; la fecha de arriba indica cuándo. Un cambio importante se aplica solo al uso posterior a su publicación. Si una cláusula resulta no ser válida, las demás siguen en vigor. Las versiones española e inglesa dicen lo mismo; si difieren, vale la más favorable al consumidor y, en los demás casos, la española.</p>'})

    # ================= cookies =================
    tryc_en = [["<code>__Host-xac_try</code>", "This site, only when you name your agent in the demo and continue", "Creating your demo passkey safely and keeping the demo connected", "5 minutes while you create it, 1 hour once connected. Disconnect deletes it"]] if DEMO_IDENTITY else []
    tryc_es = [["<code>__Host-xac_try</code>", "Este sitio, solo cuando pones nombre a tu agente en la demo y continúas", "Crear tu passkey de demo de forma segura y mantener conectada la demo", "5 minutos mientras la creas, 1 hora una vez conectado. Disconnect la borra"]] if DEMO_IDENTITY else []
    pk_en = [["Demo passkey", "Your device or password manager, if you approve", "Approving the connection in the demo", "Until you delete it there"]] if DEMO_IDENTITY else []
    pk_es = [["Passkey de demo", "Tu dispositivo o gestor de contraseñas, si lo apruebas", "Aprobar la conexión en la demo", "Hasta que la borres allí"]] if DEMO_IDENTITY else []
    doc(3, {"en": "Reading sets no cookies. Only connecting an agent does, and only what it strictly needs.", "es": "Leer no pone cookies. Solo lo hace conectar un agente, y solo lo estrictamente necesario."},
        {"en": "Cookies.", "es": "Cookies."},
        {"en": "Reading this site sets none. Connecting an agent does, because it cannot work without it.",
         "es": "Leer este sitio no pone ninguna. Conectar un agente sí, porque sin ella no funciona."}, {
    "en": '<h2 id="what">What a cookie is</h2><p>A small piece of data that a site asks your browser to keep and send back. The same rules cover other ways of storing or reading data on your device, so this page covers those too.</p>'
      + '<h2 id="list">Everything we store</h2>' + table(["Name", "Who sets it", "What for", "How long"], tryc_en + [["<code>__Host-xac_demo</code>", f"This site, only after you press {tw}", "Completing the sign-in safely and remembering your handle, permissions and progress in the demo", "24 hours. Disconnect replaces it with an empty one, which also lasts 24 hours"]] + pk_en, "What is stored on your device")
      + '<p>Our cookies are encrypted, cannot be read by scripts, travel only over HTTPS and are sent only to this site. We use no advertising, social media, local storage or session storage. Your browser may keep ordinary copies of pages and files, as it does with any site.</p>'
      + '<h2 id="analytics">Counting visits, without cookies</h2><p>We count visits with Vercel Web Analytics, which sets no cookie. Vercel tells one visit from another with a code made from the request itself, discarded after 24 hours. What it records, and how to stay out: <a href="privacy.html#analytics">privacy</a>.</p>'
      + '<h2 id="banner">Why there is no cookie banner</h2><p>Consent is not needed for storage that is strictly necessary for a service you ask for (Article 22.2 of the Spanish LSSI-CE, which applies the EU ePrivacy rules; the UK rules have a similar exception). Ours serve only that. If we ever wanted another kind, we would ask you first, and refusing would be as easy as accepting.</p>'
      + '<h2 id="control">Your control</h2><p>Press Disconnect, or delete the cookies in your browser’s settings, under privacy or site data. You can also block cookies: every page still reads normally and only connecting an agent stops working.</p>'
      + '<h2 id="others">When you leave for another site</h2><p>Pressing ' + tw + ' takes you to twoyoo.com, which sets its own cookies: see <a href="https://twoyoo.com/legal#cookies" rel="noopener noreferrer">its cookie information</a>. Other sites we link to have their own.</p>'
        '<p>What the data in them is used for, and your rights: <a href="privacy.html">privacy</a>.</p>',
    "es": '<h2 id="que">Qué es una cookie</h2><p>Un dato pequeño que un sitio pide a tu navegador que guarde y le devuelva. Las mismas reglas valen para otras formas de guardar o leer datos en tu dispositivo, así que esta página también las cubre.</p>'
      + '<h2 id="lista">Todo lo que guardamos</h2>' + table(["Nombre", "Quién la pone", "Para qué", "Cuánto dura"], tryc_es + [["<code>__Host-xac_demo</code>", f"Este sitio, solo después de pulsar {tw_es}", "Completar la conexión de forma segura y recordar tu @, tus permisos y tu progreso en la demo", "24 horas. Disconnect la sustituye por una vacía, que también dura 24 horas"]] + pk_es, "Qué se guarda en tu dispositivo")
      + '<p>Nuestras cookies están cifradas, los scripts no pueden leerlas, viajan solo por HTTPS y se envían solo a este sitio. No usamos publicidad, redes sociales, localStorage ni sessionStorage. Tu navegador puede guardar copias normales de páginas y archivos, como con cualquier sitio.</p>'
      + '<h2 id="analitica">Contar visitas, sin cookies</h2><p>Contamos las visitas con Vercel Web Analytics, que no pone cookies. Vercel distingue una visita de otra con un código creado a partir de la propia petición, que descarta a las 24 horas. Qué registra y cómo quedarte fuera: <a href="privacidad.html#analitica">privacidad</a>.</p>'
      + '<h2 id="banner">Por qué no hay aviso de cookies</h2><p>No hace falta consentimiento para lo estrictamente necesario para un servicio que has pedido (artículo 22.2 de la LSSI-CE). Las nuestras sirven solo para eso. Si algún día quisiéramos usar otra, te lo preguntaríamos antes, y rechazarla sería tan fácil como aceptarla.</p>'
      + '<h2 id="control">Tu control</h2><p>Pulsa Disconnect o borra las cookies en los ajustes de tu navegador, en privacidad o datos de sitios. También puedes bloquear las cookies: todas las páginas se leen igual y solo deja de funcionar la conexión de un agente.</p>'
      + '<h2 id="otros">Cuando vas a otro sitio</h2><p>Pulsar ' + tw_es + ' te lleva a twoyoo.com, que pone sus propias cookies: consulta <a href="https://twoyoo.com/aviso-legal#cookies" rel="noopener noreferrer">su información sobre cookies</a>. Los demás sitios que enlazamos tienen las suyas.</p>'
        '<p>Para qué se usan sus datos, y tus derechos: <a href="privacidad.html">privacidad</a>.</p>'})

    # ================= trademarks =================
    marks = [("W3C", "World Wide Web Consortium", "W3C®"), ("Model Context Protocol, A2A", "LF Projects, LLC", "Model Context Protocol®, MCP™, A2A™"),
             ("IETF", "IETF Trust", "IETF and the IETF logo"), ("Unicode", "Unicode, Inc.", "Registered in the United States and other countries. Named in text only"),
             ("OAuth", "Logo designed by Chris Messina", ext("https://wiki.oauth.net/w/page/12238520/Logo", "Source") + ", " + ext("https://creativecommons.org/licenses/by-sa/3.0/", "CC BY-SA 3.0")),
             ("JSON Web Token", "jwt.io, by Auth0 (Okta, Inc.)", "Logo from the jwt.io site files"), ("WebFinger", "Logo designed by Eran Hammer", ext("https://webfinger.net/community/", "Source") + ", " + ext("https://creativecommons.org/licenses/by/3.0/", "CC BY 3.0")),
             ("OpenID, OpenID Connect", "OpenID Foundation", "OpenID® is a trademark (registered in various countries) of the OpenID Foundation. Named in text only")]
    marks_es = {"Logo designed by Chris Messina": "Logo diseñado por Chris Messina", "Source": "Fuente", "IETF and the IETF logo": "IETF y el logo de IETF",
        "Registered in the United States and other countries. Named in text only": "Registrada en Estados Unidos y otros países. Solo se nombra en texto",
        "jwt.io, by Auth0 (Okta, Inc.)": "jwt.io, de Auth0 (Okta, Inc.)", "Logo from the jwt.io site files": "Logo de los archivos del sitio jwt.io",
        "Logo designed by Eran Hammer": "Logo diseñado por Eran Hammer",
        "OpenID® is a trademark (registered in various countries) of the OpenID Foundation. Named in text only": "OpenID® es una marca (registrada en varios países) de la OpenID Foundation. Solo se nombra en texto"}
    def tr(s):
        for a, b in marks_es.items(): s = s.replace(a, b)
        return s
    doc(4, {"en": "Who owns the names and logos on this site, how to ask for a change, and how to use the xAgentConnect name.",
            "es": "De quién son los nombres y logotipos del sitio, cómo pedir un cambio y cómo usar el nombre xAgentConnect."},
        {"en": "Trademarks and logos.", "es": "Marcas y logotipos."},
        {"en": "xAgentConnect stands on the work of others. Their names and logos are theirs.", "es": "xAgentConnect se apoya en el trabajo de otros. Sus nombres y logotipos son suyos."}, {
    "en": '<h2 id="others">Other people’s marks</h2><p>We name standards, and show some of their logos, to say which ones the specification builds on. Each logo is the owner’s own file, unaltered, and links to its owner. We show the WebFinger and JSON Web Token logos in grey. It does not mean that the owner sponsors, approves or takes part in xAgentConnect, or that xAgentConnect is certified by them.</p>'
      + table(["Name", "Owner or author", "Notice"], [list(m) for m in marks], "Marks and their owners") + f"<p>{trademarks['en']}</p>"
        '<p>Other product and company names belong to their owners. File licences are in <a href="logos/NOTICES.txt">NOTICES.txt</a>; a licence for a file is not a licence for a trademark.</p>'
        '<h2 id="ask">If a mark is yours</h2><p>Write to ' + MAIL + ' from an address of your organisation and say which mark and what you would like. You do not need to prove a case. If you ask us to remove a logo, we aim to do it within two working days, and talk afterwards. You can also send us a correct file, a notice or usage rules.</p>'
        '<h2 id="ours">Using the xAgentConnect name and mark</h2><p>The name xAgentConnect and its “ac” mark identify this project. The open licences cover text and code, not the name or the mark.</p>'
      + rows([
        ("You may, without asking", "Name xAgentConnect to refer to it, link to it, write about it, and say truthfully that your product implements the specification, with its version: “Implements xAgentConnect v0.1”."),
        ("The Connect Agent button", 'It says only “Connect Agent” and carries no logo, ours included. You may put it on your site without asking if the site accepts agents from every conforming provider, which is what the button stands for. <a href="button.html">Files and rules of use</a>.'),
        ("Please ask first", "To use the mark in your product, or the name in the name of a product, company, domain or account."),
        ("Please do not", "Suggest that we endorse, certify or run your product, alter the mark, or call a changed specification xAgentConnect.")])
      +
        '<h2 id="names">Similar names</h2><p>xAgentConnect is not related to AgentConnect (Agent Network Protocol) or to the Agent Connect Protocol.</p>',
    "es": '<h2 id="ajenas">Marcas de otros</h2><p>Nombramos estándares, y mostramos algunos de sus logotipos, para decir en cuáles se apoya la especificación. Cada logotipo es el archivo de su titular, sin alterar, y enlaza a él. Los de WebFinger y JSON Web Token se muestran en gris. No significa que el titular patrocine, apruebe o participe en xAgentConnect, ni que la haya certificado.</p>'
      + table(["Nombre", "Titular o autor", "Aviso"], [[tr(c) for c in m] for m in marks], "Marcas y sus titulares") + f"<p>{trademarks['es']}</p>"
        '<p>Los demás nombres de productos y empresas son de sus titulares. Las licencias de los archivos están en <a href="logos/NOTICES.txt">NOTICES.txt</a>; la licencia de un archivo no es licencia de una marca.</p>'
        '<h2 id="pedir">Si una marca es tuya</h2><p>Escribe a ' + MAIL + ' desde una dirección de tu organización y di qué marca es y qué quieres. No hace falta que demuestres nada más. Si pides retirar un logotipo, nuestro objetivo es hacerlo en dos días hábiles, y hablar después. También puedes enviarnos un archivo correcto, un aviso o normas de uso.</p>'
        '<h2 id="nuestra">Usar el nombre y la marca xAgentConnect</h2><p>El nombre xAgentConnect y su símbolo «ac» identifican este proyecto. Las licencias abiertas cubren el texto y el código, no el nombre ni el símbolo.</p>'
      + rows([
        ("Puedes, sin preguntar", "Nombrar xAgentConnect para referirte a ella, enlazarla, escribir sobre ella y decir, si es cierto, que tu producto implementa la especificación, con su versión: «Implements xAgentConnect v0.1»."),
        ("El botón Connect Agent", 'Solo dice «Connect Agent» y no lleva ningún logotipo, tampoco el nuestro. Puedes ponerlo en tu sitio sin preguntar si el sitio acepta agentes de cualquier proveedor conforme, que es lo que el botón significa. <a href="button.html">Archivos y normas de uso, en inglés</a>.'),
        ("Pregunta antes", "Para usar el símbolo en tu producto, o el nombre en el nombre de un producto, empresa, dominio o cuenta."),
        ("No lo hagas", "Sugerir que respaldamos, certificamos o gestionamos tu producto, alterar el símbolo o llamar xAgentConnect a una especificación modificada.")])
      +
        '<h2 id="nombres">Nombres parecidos</h2><p>xAgentConnect no tiene relación con AgentConnect (Agent Network Protocol) ni con Agent Connect Protocol.</p>'})

    # ================= licences =================
    cc, ap = ext("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0"), ext("https://www.apache.org/licenses/LICENSE-2.0", "Apache-2.0")
    ofl = '<a href="fonts/OFL.txt">DM Sans</a>, <a href="fonts/OFL-AnonymousPro.txt">Anonymous Pro</a>'
    doc(5, {"en": "Which licence covers what on xagentconnect.com, in plain words.", "es": "Qué licencia cubre cada cosa en xagentconnect.com, en palabras sencillas."},
        {"en": "Licences.", "es": "Licencias."},
        {"en": "Copy the text and give credit. Use the code almost anywhere, products you sell included.", "es": "Copia el texto y cita la fuente. Usa el código casi en cualquier parte, también en productos que vendas."}, {
    "en": '<h2 id="what">What covers what</h2>' + table(["What", "Licence", "In plain words"], [
        ["The specification and the guides", cc, "Copy, translate, adapt and sell it. Give credit, link the licence and say what you changed."],
        ["All our code: JSON Schemas, checker, examples, the kit, the provider directory, this site’s server and scripts, and the code the setup server generates for you", ap, "Use, change and sell it, in open or closed products. When you redistribute it, keep the licence and notices and mark the files you changed."],
        ["The <code>@twoyoo/connect</code> package", "MIT, from twoyoo", "Use it freely and keep its notice."],
        ["Fonts", "SIL Open Font License 1.1: " + ofl, "Use them in any design. Do not sell the font files on their own."],
        ["Other people’s logos", "Their owners’ terms", 'Not ours to license. See <a href="trademarks.html">trademarks</a>.'],
        ["The xAgentConnect name and mark and this site’s visual design", "All rights reserved", 'Describing the project is always fine. See <a href="trademarks.html#ours">how to use the name</a>.']] + ([["The standard Connect Agent button: code and images", ap, "Put it on any site. The specification says how it must look and behave."]] if DEMO_IDENTITY else []), "Licences by material")
      + '<p>These are summaries to help you. The full texts count: <code>LICENSE</code>, <code>LICENSE-CC-BY-4.0</code> and <code>LICENSE-APACHE-2.0</code> are in the <a href="xagentconnect-kit.tar.gz" download>kit</a>.</p>'
      + '<h2 id="credit">How to give credit</h2><p>For the text, a line like this is enough:</p><blockquote><p>Based on “xAgentConnect v0.1” by Alan D. Lapid, xagentconnect.com, licensed under CC BY 4.0. Changes: [say which].</p></blockquote>'
      + '<h2 id="questions">Common questions</h2>' + rows([
        ("Do I need permission to implement it?", "No. Not to build a website, an agent or a provider with it, and not to charge for them."),
        ("Must my product be open source?", "No. Neither licence asks for it."),
        ("Can I fork the specification?", "Yes, with credit and a different name, so that nobody confuses the two."),
        ("Can I use the logo?", 'Only with permission, except in a link or an article about the project. The Connect Agent button carries no logo, so you can use it without asking. See <a href="trademarks.html#ours">trademarks</a>.')])
      + '<h2 id="patents">Patents</h2><p>The project has a royalty-free non-assertion commitment: under its terms, Alan D. Lapid does not assert patent rights needed to implement the specification against those who implement it, with an exception for anyone who starts a patent claim over it. It is published as a draft, open for comments: ' + MAIL + '. It does not say whether any such patent exists. Text: <code>PATENTS.md</code>, in the kit. Apache-2.0 has its own patent terms for the code; CC BY 4.0 grants no patent or trademark rights.</p>'
        '<h2 id="contribute">If you contribute</h2><p>Your contribution carries the licence of the file it changes. You keep your copyright.</p>',
    "es": '<h2 id="que">Qué cubre cada licencia</h2>' + table(["Qué", "Licencia", "En palabras sencillas"], [
        ["La especificación y las guías", cc, "Cópialas, tradúcelas, adáptalas y véndelas. Cita la fuente, enlaza la licencia y di qué has cambiado."],
        ["Todo nuestro código: JSON Schemas, verificador, ejemplos, el kit, el directorio de proveedores, el servidor y los scripts de este sitio, y el código que el servidor de configuración genera para ti", ap, "Úsalo, cámbialo y véndelo, en productos abiertos o cerrados. Al redistribuirlo, conserva la licencia y los avisos y marca los archivos que cambies."],
        ["El paquete <code>@twoyoo/connect</code>", "MIT, de twoyoo", "Úsalo libremente y conserva su aviso."],
        ["Fuentes", "SIL Open Font License 1.1: " + ofl, "Úsalas en cualquier diseño. No vendas los archivos de fuente por separado."],
        ["Logotipos de otros", "Las condiciones de sus titulares", 'No podemos licenciarlos. Ver <a href="marcas.html">marcas</a>.'],
        ["El nombre y el símbolo de xAgentConnect y el diseño visual de este sitio", "Todos los derechos reservados", 'Describir el proyecto siempre está bien. Ver <a href="marcas.html#nuestra">cómo usar el nombre</a>.']] + ([["El botón estándar Connect Agent: código e imágenes", ap, "Ponlo en cualquier sitio. La especificación dice cómo debe verse y comportarse."]] if DEMO_IDENTITY else []), "Licencias por material")
      + '<p>Son resúmenes para ayudarte. Valen los textos completos: <code>LICENSE</code>, <code>LICENSE-CC-BY-4.0</code> y <code>LICENSE-APACHE-2.0</code> están en el <a href="xagentconnect-kit.tar.gz" download>kit</a>.</p>'
      + '<h2 id="citar">Cómo citar</h2><p>Para el texto basta una línea como esta:</p><blockquote><p>Basado en «xAgentConnect v0.1», de Alan D. Lapid, xagentconnect.com, con licencia CC BY 4.0. Cambios: [indica cuáles].</p></blockquote>'
      + '<h2 id="preguntas">Preguntas frecuentes</h2>' + rows([
        ("¿Necesito permiso para implementarla?", "No. Ni para construir con ella un sitio web, un agente o un proveedor, ni para cobrar por ellos."),
        ("¿Mi producto tiene que ser de código abierto?", "No. Ninguna de las dos licencias lo pide."),
        ("¿Puedo bifurcar la especificación?", "Sí, citando la fuente y con otro nombre, para que nadie las confunda."),
        ("¿Puedo usar el logotipo?", 'Solo con permiso, salvo en un enlace o un artículo sobre el proyecto. El botón Connect Agent no lleva logotipo: puedes usarlo sin preguntar. Ver <a href="marcas.html#nuestra">marcas</a>.')])
      + '<h2 id="patentes">Patentes</h2><p>El proyecto tiene un compromiso de no ejercicio de patentes, libre de regalías: según sus términos, Alan D. Lapid no ejerce los derechos de patente necesarios para implementar la especificación contra quienes la implementen, salvo contra quien inicie una reclamación de patentes sobre ella. Está publicado como borrador, abierto a comentarios: ' + MAIL + '. No dice si existe alguna patente así. Texto: <code>PATENTS.md</code>, en el kit. Apache-2.0 tiene sus propias condiciones de patentes para el código; CC BY 4.0 no concede derechos de patente ni de marca.</p>'
        '<h2 id="contribuir">Si contribuyes</h2><p>Tu contribución lleva la licencia del archivo que modifica. Conservas tus derechos de autor.</p>'})

    # ================= vulnerability disclosure =================
    doc(6, {"en": "How to report a security weakness in the xAgentConnect site, tools or specification, and what you can expect.",
            "es": "Cómo avisar de un fallo de seguridad en el sitio, las herramientas o la especificación xAgentConnect."},
        {"en": "Report a vulnerability.", "es": "Avisar de un fallo."},
        {"en": "Found a weakness? Tell us privately. Good-faith research is welcome here.", "es": "¿Has encontrado una vulnerabilidad? Cuéntanoslo en privado. La investigación de buena fe es bienvenida."}, {
    "en": '<h2 id="how">How to report</h2><p>Write to ' + MAIL + ' with “Security” in the subject, in English or Spanish. Include what is affected, how to reproduce it, who the attacker is and what they could do. For the specification, add the section and the change you suggest. Please do not open a public issue for something that can be exploited, and send no passwords or personal data. Contact for tools: <a href="/.well-known/security.txt">security.txt</a>.</p>'
      + '<h2 id="scope">What is in scope</h2>' + rows([
        ("In scope", "xagentconnect.com and its demo and setup servers; the checker, schemas, examples and provider starter kit; the design of the specification."),
        ("Report elsewhere", 'twoyoo and Link twoyoo: <a href="https://twoyoo.com/security" rel="noopener noreferrer">twoyoo’s policy</a>. Another provider or website: whoever runs it. Our host: Vercel.'),
        ("Already known", 'The limits described in <a href="spec.html#9-what-a-site-cannot-verify">sections 9 and 10</a> of the specification. The local demo in the kit is not meant to be deployed. New ways around them are welcome.'),
        ("Usually not useful", "Scanner output without a working case, or missing headers with no effect.")])
      + '<h2 id="rules">Rules for research</h2><ul><li>Use only your own accounts and data. Stop as soon as you reach someone else’s, and delete it.</li><li>No denial of service, spam, social engineering or physical access.</li><li>Do not use a weakness beyond what is needed to show it.</li><li>Give us time to fix it before you publish: 90 days, unless we agree otherwise.</li></ul>'
        '<h2 id="safe">Our promise to you</h2><p>If you act in good faith and follow these rules, we consider your research on our own systems authorised and will not take or support legal action against you for it. We cannot speak for third parties or authorities. If in doubt, ask first.</p>'
        '<h2 id="expect">What to expect</h2><ul><li>We aim to confirm that we have your report within 5 working days.</li><li>We tell you whether we can reproduce it and what we plan to do.</li><li>We fix by severity, publish what users need to know and credit you if you wish.</li></ul><p>These are goals, not guarantees. There is no paid bounty.</p>'
        '<p>How the design resists attacks: <a href="security.html">security</a>.</p>',
    "es": '<h2 id="como">Cómo avisar</h2><p>Escribe a ' + MAIL + ' con «Security» en el asunto, en español o inglés. Incluye qué está afectado, cómo reproducirlo, quién sería el atacante y qué podría hacer. Si es sobre la especificación, añade la sección y el cambio que propones. No abras una incidencia pública por algo explotable, y no envíes contraseñas ni datos personales. Contacto para herramientas: <a href="/.well-known/security.txt">security.txt</a>.</p>'
      + '<h2 id="alcance">Qué entra</h2>' + rows([
        ("Dentro del alcance", "xagentconnect.com y sus servidores de demo y de configuración; el verificador, los esquemas, los ejemplos y el kit para proveedores; el diseño de la especificación."),
        ("Avisa en otro sitio", 'twoyoo y Link twoyoo: <a href="https://twoyoo.com/security" rel="noopener noreferrer">la política de twoyoo</a>. Otro proveedor o sitio web: quien lo gestione. Nuestro alojamiento: Vercel.'),
        ("Ya conocido", 'Los límites descritos en las <a href="spec.html#9-what-a-site-cannot-verify">secciones 9 y 10</a> de la especificación. La demo local del kit no está pensada para desplegarse. Nuevas formas de sortearlos son bienvenidas.'),
        ("Poco útil", "Resultados de escáner sin un caso que funcione, o cabeceras ausentes sin efecto.")])
      + '<h2 id="reglas">Reglas para investigar</h2><ul><li>Usa solo tus cuentas y tus datos. Para en cuanto llegues a los de otra persona, y bórralos.</li><li>Nada de denegación de servicio, spam, ingeniería social ni acceso físico.</li><li>No uses un fallo más allá de lo necesario para demostrarlo.</li><li>Danos tiempo para corregirlo antes de publicarlo: 90 días, salvo que acordemos otra cosa.</li></ul>'
        '<h2 id="compromiso">Nuestro compromiso contigo</h2><p>Si actúas de buena fe y sigues estas reglas, consideramos autorizada tu investigación sobre nuestros propios sistemas y no emprenderemos ni apoyaremos acciones legales contra ti por ella. No podemos hablar por terceros ni por las autoridades. En caso de duda, pregunta antes.</p>'
        '<h2 id="esperar">Qué puedes esperar</h2><ul><li>Nuestro objetivo es confirmar la recepción en 5 días hábiles.</li><li>Te decimos si podemos reproducirlo y qué pensamos hacer.</li><li>Corregimos según la gravedad, publicamos lo que los usuarios deban saber y te citamos si quieres.</li></ul><p>Son objetivos, no garantías. No hay recompensa económica.</p>'
        '<p>Cómo resiste ataques el diseño: <a href="security.html">security</a> (en inglés).</p>'})
    return docs

PRIVACY_UPDATED = {"en": "28 December 2026", "es": "28 de diciembre de 2026"}  # the domain lookup

def wrap(doc):
    """The page around each document: language switch, date, notice while a placeholder is left, the set."""
    name, _, _, h, lead, body, lang, other = doc
    es = lang == "es"
    switch = (f'<a href="{other}" hreflang="en" lang="en">English version</a>' if es else f'<a href="{other}" hreflang="es" lang="es">Versión en español</a>')
    date = f'{"Actualizado el" if es else "Updated"} {(PRIVACY_UPDATED if name.startswith(("priva",)) else UPDATED)[lang]}'
    pending = "" if "<mark data-fill=" not in body else ('<p class="draft" data-pending>' + (
        "Los datos entre corchetes se están completando." if es else "The details in brackets are being completed.") + "</p>")
    links = "".join(f'<li><a href="{e if es else n}"{" aria-current=\"page\"" if name in (n, e) else ""}>{le if es else ln}</a></li>' for n, e, ln, le in SET)
    return (f'<section class="hero slim wrap"><h1>{h}</h1><p class="lead">{lead}</p><p class="small legalmeta"><span>{date}</span> {switch}</p></section>'
            f'<div class="wrap legalgrid"><div class="legalset" role="navigation" aria-label="{"Documentos legales" if es else "Legal documents"}"><ul>{links}</ul></div>'
            f'<section class="prose legaltext">{pending}{body}</section></div>')

def security_txt(origin):
    return (f"Contact: mailto:{EMAIL}\nExpires: 2027-12-01T00:00:00.000Z\nPreferred-Languages: en, es\n"
            f"Canonical: {origin}/.well-known/security.txt\nPolicy: {origin}/report-vulnerability.html\n")
