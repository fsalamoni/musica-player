#!/usr/bin/env bash
# Cria os áudios que os testes de tela usam. Precisa do ffmpeg.
set -e
S="${SONS:-/tmp/sons}"
mkdir -p "$S/Music/Djavan" "$S/Music/Baixadas" "$S/WhatsApp Voice Notes"
ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }
ff -f lavfi -i "color=c=orange:s=500x500" -frames:v 1 "$S/capa.jpg"
ff -f lavfi -i "sine=f=440:d=200" -i "$S/capa.jpg" -map 0 -map 1 -filter:a "tremolo=f=0.2:d=0.8" -b:a 64k -metadata title=Oceano -metadata artist=Djavan -metadata album=Djavan -metadata genre=MPB -metadata track=3 "$S/Music/Djavan/03 oceano.mp3"
ff -f lavfi -i "sine=f=330:d=95" -b:a 64k -metadata title=Sina -metadata artist=Djavan -metadata album=Luz "$S/Music/Djavan/sina.mp3"
ff -f lavfi -i "sine=f=331:d=96" -b:a 96k -metadata title=Sina -metadata artist=djavan -metadata album=Luz "$S/Music/Baixadas/sina (1).mp3"
ff -f lavfi -i "sine=f=550:d=100" -b:a 64k "$S/Music/Baixadas/Tim Maia - Azul da Cor do Mar.mp3"
ff -f lavfi -i "sine=f=600:d=45" -b:a 64k "$S/Music/faixa nova.mp3"
ff -f lavfi -i "sine=f=200:d=8" -c:a libopus "$S/WhatsApp Voice Notes/PTT-20250102-WA0001.opus"
cp "$S/Music/Djavan/sina.mp3" "$S/Music/Baixadas/copia.mp3"
echo nada > "$S/Music/quebrada.mp3"
