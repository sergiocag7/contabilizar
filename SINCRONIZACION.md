# Activar la sincronización con Google Drive

La app guarda tus datos en un archivo (`contabilizar-datos.json`) dentro del Google Drive
de **la cuenta que tú elijas**. Para que Google permita a la app escribir en tu Drive,
hay que crear una vez un **ID de cliente** (gratis, unos 5 minutos).

> Hazlo con la misma cuenta de Google en la que quieres guardar los datos, o añade esa
> cuenta como «usuario de prueba» en el paso 3.

## 1. Crear un proyecto
1. Entra en <https://console.cloud.google.com/> con tu cuenta de Google.
2. Arriba, en el selector de proyectos, pulsa **Proyecto nuevo** → nombre `Contabilizar` → **Crear**.

## 2. Activar la API de Google Drive
1. Ve a <https://console.cloud.google.com/apis/library/drive.googleapis.com>
   (con el proyecto `Contabilizar` seleccionado).
2. Pulsa **Habilitar**.

## 3. Pantalla de consentimiento
1. Ve a **APIs y servicios → Pantalla de consentimiento de OAuth** (o «Google Auth Platform»).
2. Tipo de usuario: **Externo**. Nombre de la app: `Contabilizar`. Pon tu email donde lo pida.
3. En **Público / Usuarios de prueba**, añade el email de la cuenta de Google **donde quieres
   guardar los datos**. (Mientras la app esté «en pruebas», solo esas cuentas pueden conectarse.)
4. No hace falta publicarla ni que Google la verifique: es solo para ti.

## 4. Crear el ID de cliente
1. Ve a **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**.
2. Tipo de aplicación: **Aplicación web**. Nombre: `Contabilizar web`.
3. En **Orígenes de JavaScript autorizados** añade:
   - `https://sergiocag7.github.io`
4. Deja vacío «URI de redireccionamiento». Pulsa **Crear**.
5. Copia el **ID de cliente** (termina en `.apps.googleusercontent.com`).

## 5. Ponerlo en la app
- **Opción recomendada:** pégalo en `config.js` (`googleClientId: '…'`) y publica la web.
  Así funciona en todos tus dispositivos sin hacer nada más.
- **Opción rápida:** en la app, **Ajustes → Sincronización con Google Drive**, pégalo y pulsa «Guardar ID»
  (hay que hacerlo en cada dispositivo).

## 6. Conectar
En **Ajustes → Conectar con Google Drive**, elige la cuenta. Google avisará de que la app
«no está verificada» (es normal, la has creado tú): pulsa **Continuar**.
Repite el paso 6 en cada dispositivo con la misma cuenta y los datos se combinarán.

### Cómo funciona
- Cada cambio se sube solo unos segundos después.
- Si cambias cosas en dos dispositivos, se combinan: para cada movimiento gana la versión más reciente y los borrados se respetan.
- La app solo puede ver el archivo que ella misma crea; no tiene acceso al resto de tu Drive.
- Por seguridad, Google caduca la sesión cada hora: si ves el botón **☁️ Sincronizar** arriba, púlsalo.
