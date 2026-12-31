# BrokeGPT

**Sistema de finanzas personales: determinista, manual y privado por diseño.** [English](README.md)

BrokeGPT te ayuda a entender cuánto dinero tienes disponible para gastar después de las obligaciones, las tarjetas y los reembolsos. Incluye Today (Hoy), Caps (límites), Adjustments (ajustes), Accounts (cuentas), Budget (presupuesto) y Simulate (simular). La interfaz retro en inglés funciona en escritorio y móvil. No conecta bancos, no requiere hojas de cálculo ni una base de datos de pago y no utiliza IA durante la ejecución. Los cálculos se realizan en JavaScript; la instalación opcional en GitHub/Vercel guarda un único archivo JSON.

**Nunca incluyas información financiera real en esta plantilla pública.** Cada instalación requiere su propio repositorio **privado** y proyecto Vercel protegido. No existe un servicio compartido. La licencia MIT no garantiza la exactitud ni ofrece asesoramiento financiero. [Derechos de marca](BRAND.md) · [Licencias de terceros](THIRD-PARTY-NOTICES.md).

## 1. Pruébalo localmente, sin crear cuentas

Instala [Node.js 24 LTS](https://nodejs.org/) y [Git](https://git-scm.com/). Descarga el repositorio como ZIP, extráelo y abre una terminal en la carpeta que contiene `package.json`.

```sh
npm ci
npm test
npm run demo
```

Abre el archivo generado `BrokeGPT-Demo-Preview.html` desde tu explorador de archivos. Es una demostración interactiva con datos **ficticios**. Los cambios se conservan en el almacenamiento local del navegador cuando este lo permite; Reset demo restablece la demostración. No necesita token ni cuenta de GitHub o Vercel. No puede conectarse a tus registros reales ni reemplazarlos.

`npm run dev` abre la aplicación real en http://127.0.0.1:3000, pero, por diseño, no puede leer información financiera real en desarrollo ni en previews. Para probar la interfaz en localhost con una simulación temporal y ficticia de GitHub, ejecuta `node tests/local-mock-server.mjs` y abre http://127.0.0.1:32147. Al reiniciar, se restablecen los datos simulados. No introduzcas información real.

## 2. Crea tu repositorio privado

1. En el repositorio de publicación, selecciona **Use this template → Create a new repository**. Elige tu cuenta, un nombre propio (por ejemplo `mis-finanzas`) y visibilidad **Private**. No selecciones Include all branches ni crees un fork público. Consulta las [instrucciones de GitHub](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-repository-from-a-template).
2. Verifica que el nuevo repositorio muestre **Private**. Clona únicamente ESE nuevo repositorio, sustituyendo el usuario y nombre del ejemplo. Utiliza el inicio de sesión habitual de GitHub si te lo solicita:

```sh
git clone https://github.com/TU-USUARIO/TU-REPOSITORIO-PRIVADO.git
cd TU-REPOSITORIO-PRIVADO
npm ci
npm test
git branch --show-current
```

La rama debe ser `main`. El código queda en esa rama; tus registros financieros solo pertenecen a una rama separada llamada `finance-data`. Nunca combines esa rama con la plantilla, la compartas, la publiques ni conviertas tu repositorio privado en público.

## 3. Inicializa tus registros una sola vez

Desde la raíz de tu proyecto privado en la rama main, crea una carpeta de trabajo separada para los datos:

```sh
git worktree add -b finance-data ../mis-datos-financieros
npm run init:data -- ../mis-datos-financieros/data.json UTC 50
```

El último comando genera un registro **vacío**, con saldos cero, cuentas obligatorias de corriente y reserva, entradas de ingresos en cero y un registro genérico de contribución. Sustituye `UTC` por tu zona horaria IANA (por ejemplo `America/Bogota`, `Europe/Madrid`) y `50` por tu objetivo diario en USD. El script valida el esquema completo, no sobrescribe un archivo existente, no crea datos bajo `public/` ni realiza llamadas de red.

Si ya tienes una exportación JSON completa de BrokeGPT/PFOS, usa este comando **en vez de** init:data; nunca sobrescribas un registro existente:

```sh
npm run prepare:data -- /ruta/privada/mi-exportacion-completa.json ../mis-datos-financieros/data.json
```

Se requieren todas las tablas y la configuración correspondientes; los datos de demostración se rechazan. Revisa tus datos de manera privada antes de continuar.

Desde la carpeta de trabajo nueva:
```sh
cd ../mis-datos-financieros
git branch --show-current
git remote -v
```
Comprueba que estás en **finance-data** y que el remoto apunta únicamente a TU repositorio **privado**. Si no es así, detente. Si ya existe un archivo de datos remoto, no lo reemplaces. Solo en la rama privada nueva correcta:

```sh
git add -f data.json
git commit -m "Initialize private financial ledger"
git push -u origin finance-data
cd ../TU-REPOSITORIO-PRIVADO
```

Se utiliza `-f` porque la plantilla ignora deliberadamente `data.json`. Verifica en GitHub que el archivo aparezca solo en **finance-data**, no en main ni en una rama pública. Guarda las copias de seguridad fuera de la plantilla y de `public/`. La configuración de Vercel impide despliegues automáticos desde la rama de datos.

## 4. Despliega en tu propio proyecto Vercel

1. Crea tu cuenta o inicia sesión en [Vercel](https://vercel.com/). Importa tu repositorio **privado**. Selecciona main como rama de producción, preset **Other** (no Next.js), directorio raíz `./`, Node **24.x**, directorio de salida `public`, sin comando especial de instalación ni compilación. `vercel.json` incluye las reglas. Haz el despliegue inicial sin credenciales: por diseño no podrá leer datos compartidos.
2. Antes de agregar un token, en Settings → **Deployment Protection** activa Vercel Authentication para **All Deployments**, incluida producción. No uses enlaces compartibles, excepciones ni tokens para omitir la protección. En una ventana privada sin sesión, comprueba que la URL de producción, `/api/pfos`, las URLs generadas y de preview exijan autenticación. No añadas credenciales ni datos reales si el proyecto es accesible públicamente. Si no puedes verificar la protección, detente. Da acceso solo a las personas que podrán consultar tus registros. Con escritura habilitada, técnicamente todas las personas autorizadas pueden editar; no hay roles de edición separados dentro de BrokeGPT.
3. En GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens, genera un token limitado **solo al nuevo repositorio privado**, con Contents read/write y Metadata read. Selecciona un vencimiento y renuévalo cuando corresponda. No compartas el token por chat ni lo subas a GitHub.
4. En Settings → Environment Variables de Vercel, crea las siguientes variables **solo en Production**. Marca el token como secreto. No lo coloques en Preview, Development ni en código público.

| Variable | Valor |
| --- | --- |
| `BROKEGPT_GITHUB_OWNER` | Tu usuario o propietario de GitHub |
| `BROKEGPT_GITHUB_REPO` | Nombre de tu repositorio privado independiente |
| `BROKEGPT_GITHUB_TOKEN` | Token fine-grained (secreto) |
| `BROKEGPT_ALLOWED_ORIGIN` | Origen HTTPS protegido exacto, sin barra final ni ruta |
| `BROKEGPT_PROTECTION_CONFIRMED` | `true` solo tras las comprobaciones sin sesión del paso 2 |
| `BROKEGPT_ENABLE_WRITES` | `false` al inicio |

5. Vuelve a desplegar main con la configuración actual. Revisa otra vez la protección sin sesión. Inicia sesión y abre la aplicación: debe cargar saldos cero o tus registros importados. Verifica los totales, cuentas y configuración; descarga una copia desde **Data & backup**. Comprueba que finance-data no dispare un despliegue. Si falla alguna comprobación, mantén la escritura deshabilitada.
6. Cuando estés conforme, configura `BROKEGPT_ENABLE_WRITES=true` solo en Production y vuelve a desplegar main. Haz una actualización pequeña y deliberada, refresca y verifica el valor en otra sesión autorizada y un único commit nuevo en finance-data/data.json. Los conflictos o errores de escritura se muestran explícitamente. El despliegue nunca inicializa ni restablece los registros.

**Importante:** `BROKEGPT_PROTECTION_CONFIRMED` es una declaración del operador, no autentica a nadie. Vercel debe bloquear realmente el acceso. El servidor rechaza además entornos no confirmados, locales o de preview y repositorios públicos. No despliegues manualmente la rama de datos ni agregues hooks o excepciones. El tamaño máximo del JSON es 900 KiB.

Ayuda oficial: [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication) · [Node.js en Vercel](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) · [Configuración Git](https://vercel.com/docs/project-configuration/git-configuration) · [Variables de entorno](https://vercel.com/docs/environment-variables) · [Tokens fine-grained de GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).

## 5. Personaliza y utiliza

- **Accounts:** usa Edit para agregar, renombrar o retirar cuentas y tarjetas. Las cuentas obligatorias de corriente/reserva permanecen. Retirar conserva el historial y excluye el saldo de los totales. Quita primero las asignaciones activas vinculadas.
- **Budget:** edita, agrega o retira gastos, ajusta ingresos y frecuencia, agrega/renombra/retira asignaciones. El presupuesto maestro solo incluye gastos requeridos activos. Se mantiene la asignación automática del remanente.
- **Adjustments:** registra gastos y reembolsos con signo; las notas de reembolso son obligatorias. El restablecimiento mensual conserva reembolsos. Exporta antes de restablecer. Los saldos de tarjetas y cuenta corriente se mantienen de forma independiente.
- **Today / Caps / Simulate:** revisa el dinero disponible por día y límites. Simulate es de solo lectura; no guarda escenarios hipotéticos.
- **Configuración:** la zona horaria y el objetivo diario inicial se suministran con init:data. Para cambiar configuración existente o agregar otro registro de contribución, exporta la copia completa desde Data & backup, edita solo los registros Config o de contribución correspondientes en una copia local, valida con prepare:data en un archivo nuevo e importa esa copia solo después de respaldar y confirmar REPLACE. No edites el JSON guardado en paralelo.
- **Apariencia:** personaliza `public/styles.css`, el icono genérico, los PNG correspondientes, el manifiesto y `public/index.html`. La plantilla no incluye el logotipo original Human, Above All. Conserva los avisos de fuentes de terceros y lee [Derechos de marca](BRAND.md).
- **Recuperación:** deshabilita escritura, exporta el registro actual si es legible y restaura únicamente una copia completa comprobada mediante la importación protegida con la versión actual, o una revisión Git conocida en la rama privada previa revisión del propietario. Nunca restaures registros mediante un despliegue anterior.

### Convenciones financieras

El disponible diario incluye el día de hoy hasta fin de mes, según la zona horaria configurada. Saldo corriente, pasivos de tarjetas, ajustes, obligaciones y ahorros son independientes. Registrar gastos reduce la categoría restante; no debita automáticamente los saldos de cuenta o tarjeta. La nómina se asigna según prioridades y coloca el remanente en Monthly Reserve sin cambiar el saldo corriente mantenido manualmente. El presupuesto diario de referencia usa 31 días y los ingresos dos veces al mes se cuentan dos veces. Los reembolsos con signo afectan el disponible, no son depósitos en la cuenta corriente. Es una herramienta manual de planificación, no un libro bancario ni asesoría financiera.

## Pruebas y desarrollo

```sh
npm ci
npm test
```

No hay dependencias npm en ejecución. Las pruebas nativas de Node cubren cálculos, API y persistencia simulada, conflictos, controles de interfaz, activos e inicialización del registro vacío. Para pruebas opcionales de navegador en tu equipo, instala Playwright como dependencia local **solo de pruebas** y su navegador Chromium:
```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
npm run test:browser
```
Las pruebas usan únicamente simulaciones ficticias en localhost; no se conectan a tu repositorio privado. Puedes especificar un ejecutable Chromium instalado con `BROWSER_EXECUTABLE`. No subas node_modules, exportaciones privadas ni credenciales.

## Licencia

[MIT](LICENSE) — software y documentación. Los [derechos de marca](BRAND.md) y las [licencias OFL de las fuentes](THIRD-PARTY-NOTICES.md) son independientes.
