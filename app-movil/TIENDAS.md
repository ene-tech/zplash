# Fichas de Google Play y App Store

Textos para copiar y pegar al publicar la app. Las capturas se sacan desde
producción con la cuenta de revisión (ver "Cuenta de revisión" más abajo).

Desarrollador en las dos tiendas: **Servicios e Inversiones Las Águilas SpA**
(cuenta de organización, con D-U-N-S). Correo de contacto: contacto@zplash.cl.

---

## Datos comunes

| Campo | Valor |
|---|---|
| Nombre de la app | ZPlash Car Wash |
| Paquete / Bundle ID | `cl.zplash.app` |
| Categoría | Estilo de vida (Play) · Estilo de vida (App Store) |
| Sitio web | https://zplash.cl |
| Correo de soporte | contacto@zplash.cl |
| Política de privacidad | https://zplash.cl/privacidad |
| Términos del servicio | https://zplash.cl/politicas |
| Eliminar la cuenta | https://zplash.cl/privacidad#eliminar-cuenta |
| Precio | Gratis, sin compras dentro de la app (los lavados se pagan con Transbank) |
| Público | Mayores de 18 años, sin publicidad |

## Cuenta de revisión

Para el formulario "Acceso a la app" (Play) y "Información de inicio de sesión" (App Store):

- Correo: `revision@zplash.cl`
- Código: el valor de `CODIGO_REVISION_TIENDAS` en Vercel (6 dígitos). No se escribe en el repo.
- Instrucciones (pegar tal cual):

> Inicia sesión con "Ya tengo cuenta", ingresa revision@zplash.cl y toca "Enviar código". No llega ningún correo: el código para esta cuenta de revisión es fijo y es el indicado arriba. La cuenta tiene un vehículo de prueba (patente ZZZZ99). Las compras se pagan en Webpay de Transbank (servicio de lavado presencial, no contenido digital); no es necesario completar un pago para revisar la app.

---

## Google Play

**Descripción breve** (máx. 80 caracteres):

> Tu plan de lavado, tickets y descuentos de ZPlash Car Wash en tu bolsillo.

**Descripción completa:**

> ZPlash es el túnel de lavado de autos de Prieto Norte 71, Temuco. Con la app tienes todo tu lavado a mano:
>
> • Tarjeta de Socio: cada lavado suma un sello y con 10 sellos te regalamos un lavado.
> • Tu plan X5 o X3 y tus tickets: cuántos lavados te quedan y hasta cuándo valen.
> • Compra tu plan, un lavado o un pack desde el teléfono y paga con Webpay.
> • Tus descuentos a la vista, listos para usar en el local.
> • Agenda tu lavado de chasis y cambia o cancela la hora desde la app.
> • Reparte tus tickets por WhatsApp y elige qué patentes pueden usarlos.
> • Aviso cuando pasas cerca: si tienes un descuento esperándote y pasas cerca del local, te avisamos (solo si activas la ubicación; no guardamos tus recorridos).
> • Invita a tus amigos con tu link y gana descuentos cuando lo usen.
> • Administra tus patentes, tus tarjetas para el cobro automático y tus boletas.
>
> Entras con tu correo, sin contraseñas: te mandamos un código para verificar que eres tú.

**Clasificación de contenido** (cuestionario IARC): categoría "Utilidad, productividad, comunicación u otra"; responder **No** a todo (violencia, sexo, lenguaje, drogas, apuestas). Sí a "la app permite comprar bienes físicos o servicios" (no son compras dentro de la app de contenido digital).

**Anuncios:** No contiene anuncios.

**Público objetivo:** 18 años o más.

### Seguridad de los datos (Data safety)

- ¿Recopila o comparte datos? **Sí recopila y sí comparte**. Comparte con Meta solo si la persona acepta las cookies: el píxel de Meta corre dentro de la app y manda las visitas y las compras para medir los anuncios (`src/lib/metaPixel.ts`, `src/lib/metaCapi.ts`). PostHog, Transbank, Supabase y los envíos de correo y SMS procesan por cuenta nuestra y no cuentan como "compartir".
- ¿Datos cifrados en tránsito? **Sí**.
- ¿El usuario puede pedir que se borren? **Sí** → https://zplash.cl/privacidad#eliminar-cuenta

| Tipo de dato | ¿Recopilado? | ¿Compartido? | Obligatorio | Para qué |
|---|---|---|---|---|
| Información personal → Correo | Sí | No | Obligatorio | Funcionalidad, gestión de la cuenta, comunicaciones del desarrollador, Publicidad o marketing (campañas por correo) |
| Información personal → Nombre | Sí | No | Obligatorio | Funcionalidad, gestión de la cuenta, Publicidad o marketing |
| Información personal → Teléfono | Sí | No | Obligatorio (se pide al crear la cuenta) | Funcionalidad, comunicaciones del desarrollador, Publicidad o marketing (SMS) |
| Información personal → Dirección (de factura) | Sí | No | Opcional | Funcionalidad |
| Información personal → Otra (patente del vehículo, RUT y datos de factura si la pide) | Sí | No | Patente obligatoria, factura opcional | Funcionalidad, gestión de la cuenta |
| Información personal → IDs de usuario (ID interno de la cuenta) | Sí | No | Obligatorio | Funcionalidad, gestión de la cuenta |
| Información financiera → Historial de compras | Sí | Sí, con Meta (si acepta las cookies) | Obligatorio | Funcionalidad, gestión de la cuenta, Publicidad o marketing; compartido: Publicidad o marketing |
| Información financiera → Información de pago (tipo y últimos 4 dígitos de la tarjeta) | Sí | No | Opcional | Funcionalidad |
| Ubicación → Ubicación precisa | Sí | No | Opcional | Funcionalidad (cámara de la fila a menos de 20 km), Publicidad o marketing (aviso de descuento al pasar cerca del local). Precisa porque la app pide ACCESS_FINE_LOCATION y la zona es de 400 m |
| Actividad en la app → Otro contenido generado por el usuario (Libro de reclamos) | Sí | No | Opcional | Funcionalidad |
| Actividad en la app → Interacciones con la app | Sí | Sí, con Meta (si acepta las cookies) | Opcional (solo si acepta las cookies) | Estadísticas; compartido: Publicidad o marketing |
| ID de dispositivo u otros ID (token de notificaciones; cookie del píxel de Meta) | Sí | Sí, con Meta: solo la cookie del píxel | Opcional | Funcionalidad (notificaciones), Publicidad o marketing; compartido: Publicidad o marketing |

Así quedó declarado en Play Console el 21-dic-2026. En cada tipo, "temporal" va en **No** (se guarda).

Revisar esta tabla si cambia el píxel o se agrega otra herramienta de terceros a la web: la app carga zplash.cl, así que todo lo que corra en el portal cliente cuenta como de la app.

### Permiso de ubicación en segundo plano

Play pide una declaración y un **video** (subido a YouTube como "no listado", menos de 30 s) que muestre la función.

**Declaración** (guardada en Play Console el 21-dic-2026; cada cuadro admite 500 caracteres como máximo):

Objetivo de la app:

> ZPlash Car Wash es la app para los clientes de nuestro lavado de autos en Temuco, Chile. Con ella compran lavados y planes mensuales, ven el estado del plan de cada patente, usan sus tickets y descuentos, agendan servicios y reciben avisos de promociones.

Para qué usa la ubicación en segundo plano:

> Aviso al pasar cerca del local: la app registra una geocerca del sistema de 400 m alrededor del local y, cuando el cliente entra a esa zona, le avisa si tiene un descuento disponible. El aviso solo sirve si llega mientras pasa cerca con la app cerrada, por eso necesita la ubicación en segundo plano. No guardamos la ubicación ni los recorridos: solo se informa que el teléfono entró a la zona. Es opcional y se activa desde "Activar avisos".

Video (YouTube, no listado): https://youtube.com/shorts/5pHRD9-1rpE

**Qué grabar en el video:** abrir la app → Inicio → "Activar avisos" → aceptar notificaciones → aceptar ubicación "Permitir todo el tiempo" → mostrar la notificación "Estás cerca de ZPlash" (se puede mostrar una que ya llegó en la bandeja).

### Versiones

- El archivo es `android/app/build/outputs/bundle/release/app-release.aab` (`gradlew bundleRelease`).
- Antes de cada subida nueva, subir `versionCode` en `android/app/build.gradle` (1 → 2 → 3…). Play rechaza un número repetido.
- Activar "Firma de apps de Google Play" (la llave de `android/keystore/` queda como llave de subida).
- Cuenta de organización nueva: no exige la prueba cerrada de 12 personas por 14 días (eso es para cuentas personales).
- 21-dic-2026: la versión 1 (1.0) se envió a revisión de Producción, solo Chile, tomada desde "Añadir de la biblioteca" (ya estaba subida en la prueba interna). Publicación gestionada desactivada: sale sola cuando Google la aprueba.
- Advertencias que Play muestra y se pueden ignorar: sin archivo de desofuscación y sin símbolos de depuración nativos.

---

## App Store

| Campo | Valor |
|---|---|
| Subtítulo (máx. 30) | Lavado de autos en Temuco |
| Palabras clave (máx. 100) | lavado,autos,car wash,temuco,túnel,plan,lavado de auto,descuentos,zplash,auto limpio |
| URL de soporte | https://zplash.cl |
| URL de marketing | https://zplash.cl |
| Copyright | 2026 Servicios e Inversiones Las Águilas SpA |
| Clasificación de edad | 4+ (todo "Ninguno") |

**Texto promocional** (máx. 170, se cambia sin nueva versión):

> Mira tus lavados, compra tu plan y recibe un aviso cuando pases cerca de ZPlash con un descuento esperándote.

**Descripción:** la misma descripción completa de Google Play.

**Notas para el revisor** (pegar, además de la cuenta de revisión):

> ZPlash es un túnel de lavado de autos físico en Temuco, Chile. La app es el portal de nuestros clientes y suma funciones nativas del teléfono: notificaciones push (aviso de vencimiento del plan y de descuentos) y una geocerca de la región del local que avisa al cliente, con la app cerrada, cuando pasa cerca y tiene un descuento. Las compras son de un servicio presencial (lavado del vehículo en el local) y se pagan con Webpay de Transbank, por lo que no corresponde compra dentro de la app (guía 3.1.3(e)). Para probar la eliminación de cuenta: Cuenta → Eliminar mi cuenta (en la cuenta de revisión no borra datos para que la cuenta siga sirviendo a otros revisores).

**Privacidad de la app** (etiquetas): mismos datos que la tabla de Play, todos "vinculados al usuario", **ninguno usado para rastreo** (no hay App Tracking Transparency). Ubicación: "Ubicación precisa", fin "Funcionalidad de la app".

**Cifrado:** ya declarado en Info.plist (`ITSAppUsesNonExemptEncryption = false`), no pregunta nada al subir.

**Capturas:** iPhone de 6,5" (1284 × 2778). Con eso App Store acepta la ficha; iPad no hace falta porque la app es solo iPhone.
