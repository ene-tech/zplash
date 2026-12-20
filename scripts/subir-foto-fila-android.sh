#!/data/data/com.termux/files/usr/bin/bash
# Version para un celular Android viejo del script subir-foto-fila.ps1: el
# local no tiene PC (nov-2026), asi que un celular enchufado al wifi del local
# lee dos camaras Hikvision por la red interna y sube una foto de cada una cada
# 10 segundos a /api/camara/fila. Mismo criterio que el .ps1: el local empuja
# hacia afuera y el NVR no se abre a internet.
#
# Corre en Termux (instalar desde F-Droid, no desde Play Store: la de Play
# esta abandonada). Una vez en Termux:
#   pkg install curl
#   (copiar este archivo al celular como ~/subir-foto-fila.sh)
#   chmod +x ~/subir-foto-fila.sh
#
# Los datos van en ~/.fila.conf (no en este archivo, para no dejar claves en
# el repo):
#   CAMARA_IP=192.168.1.64
#   USUARIO=usuario-solo-lectura
#   CLAVE=clave-de-ese-usuario
#   CANAL=101            # la primera foto: camara 1, stream principal
#   CANAL2=201           # la segunda: camara 2. Sin esta linea no se sube
#   SECRETO=el CAMARA_FILA_SECRET de Vercel
#
# Para que arranque solo al prender el celular: instalar Termux:Boot (F-Droid),
# abrirlo una vez y crear ~/.termux/boot/fila con:
#   termux-wake-lock
#   ~/subir-foto-fila.sh >> ~/fila.log 2>&1
#
# En Ajustes de Android, quitarle a Termux la optimizacion de bateria, o el
# sistema lo corta a los minutos.

set -u
source "$HOME/.fila.conf"
CANAL="${CANAL:-101}"
CANAL2="${CANAL2:-}"
CADA="${CADA:-10}"
APP_URL="${APP_URL:-https://zplash.cl}"
FOTO="$HOME/fila.jpg"

echo "Subiendo la fila cada $CADA s desde $CAMARA_IP, canales $CANAL $CANAL2"

# $1 = numero de foto en la app (1 o 2), $2 = canal del Hikvision
subir() {
  # --digest: el Hikvision pide autenticacion Digest.
  if curl -s --max-time 8 --digest -u "$USUARIO:$CLAVE" "http://$CAMARA_IP/ISAPI/Streaming/channels/$2/picture" -o "$FOTO" \
     && [ "$(wc -c < "$FOTO")" -gt 1000 ]; then
    # El servidor rechaza lo que no sea JPEG, asi que un error de la camara
    # no pisa la ultima foto buena.
    codigo=$(curl -s --max-time 15 -o /dev/null -w "%{http_code}" -X POST "$APP_URL/api/camara/fila?camara=$1" \
      -H "x-camara-secret: $SECRETO" -H "Content-Type: image/jpeg" --data-binary "@$FOTO")
    [ "$codigo" = "200" ] || echo "$(date +%H:%M:%S) camara $1: el servidor respondio $codigo"
  else
    echo "$(date +%H:%M:%S) camara $1: no se pudo leer"
  fi
}

while true; do
  subir 1 "$CANAL"
  [ -n "$CANAL2" ] && subir 2 "$CANAL2"
  sleep "$CADA"
done
