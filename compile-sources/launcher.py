#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# SPDX-License-Identifier: MPL-2.0
"""SA Map Studio - Launcher (single distribution executable).

First run: unpacks the internal package into the 'sa-map-studio' folder next to the .exe.
Next runs: compares the package manifest (system/bundle.json) with the one of the installed folder.
If it is another build, the folder is updated to be exactly like the new package, without losing the
user's data, and the editor opens. Only one editor stays open at a time.

How the update works:
- system and test-server belong only to the program: they are replaced whole, so what no longer exists in the
  new version goes away and what is new shows up;
- in the rest of the folder (data, projects, exported) only the package files are touched: the ones of the new
  package are written and the ones that came in the previous package and are not in this one are deleted. What the
  user created (projects, exports, config.json, logs, window profile, generated thumbnails) stays as it is;
- the new package is unpacked first in a separate folder and checked. The swap is made with a
  journal (.sa-map-studio-update.json) and a backup copy of what leaves: if it fails, the power goes
  out or Windows hangs midway, the next start undoes what was left half done and the folder
  goes back to exactly the previous one;
- before touching anything, the editor and the test server must be closed;
- what the user put in test-server goes along into the new one: the recordings (/gravar) and other files of scriptfiles and
  the own models of the models folder.
"""

import os
import sys
import json
import time
import shutil
import zipfile
import threading
import subprocess

IS_WINDOWS = os.name == "nt"

ROOT_NAME = "sa-map-studio"
MANIFEST_REL = "system/bundle.json"
PROGRAM_DIRS = ("system", "test-server")      # replaced whole on update
USER_DIRS = ("projects", "exported", "data")  # never deleted
STAGING_NAME = ".sa-map-studio-update"
BACKUP_NAME = ".sa-map-studio-backup"
JOURNAL_NAME = ".sa-map-studio-update.json"
DOWNLOAD_NAME = ".sa-map-studio-download"       # where the editor downloads a new version (serve.py)
EDITOR_MUTEX = "Local\\SAMapStudio.Editor"      # created by the editor (serve.py)
LAUNCHER_MUTEX = "Local\\SAMapStudio.Launcher"  # one launcher at a time
WINDOW_TITLE = "SA Map Studio"
ENGINE_EXE = "sa-map-studio.exe"


def dir_writable(path):
    """Tests whether the folder can be written to (in Program Files, without administrator, it cannot)."""
    try:
        os.makedirs(path, exist_ok=True)
        probe = os.path.join(path, ".write-test-%d" % os.getpid())
        with open(probe, "w") as f:
            f.write("ok")
        os.remove(probe)
        return True
    except OSError:
        return False


def relaunch_as_admin():
    """Opens the executable itself again asking for administrator (UAC). True if Windows accepted."""
    if not IS_WINDOWS:
        return False
    try:
        import ctypes
        if ctypes.windll.shell32.IsUserAnAdmin():
            return False
        params = subprocess.list2cmdline(sys.argv[1:])
        r = ctypes.windll.shell32.ShellExecuteW(None, "runas", sys.executable, params, os.path.dirname(sys.executable), 1)
        return int(r) > 32
    except Exception:
        return False


def get_base_paths():
    if getattr(sys, "frozen", False):
        exe_dir = os.path.dirname(os.path.abspath(sys.executable))  # argv[0] may be relative to another folder or a short name
        res_dir = getattr(sys, "_MEIPASS", exe_dir)
    else:
        exe_dir = os.path.dirname(os.path.abspath(__file__))
        res_dir = exe_dir

    target_dir = os.path.join(exe_dir, ROOT_NAME)
    target_exe = os.path.join(target_dir, "system", ENGINE_EXE)
    return exe_dir, res_dir, target_dir, target_exe


# Launcher texts in all the editor's languages. It runs before the folder exists, so the texts
# live here and not in js/lang/*.json. New language: add a block with the code and all the keys.
TEXTS = {
    "en": {
        "open": "SA Map Studio is already open.",
        "cant_delete": "Could not delete {0}",
        "incomplete": "The package is incomplete ({0}).",
        "extracting": "Extracting: {0}",
        "installing": "Installing files",
        "done": "Done! Opening the editor",
        "t_install": "Installation",
        "t_update": "Update",
        "t_incompatible": "Incompatible version",
        "t_error": "Error",
        "t_install_error": "Installation error",
        "close_editor": "To update SA Map Studio to version {0}, close the open editor and the test server, if it is running. Save your project before closing.\n\nOpen now: {1}\n\nAfter closing, click Retry.",
        "no_bundle": "The SA Map Studio resource package was not found in the executable.",
        "recover_fail": "Could not finish the previous update:\n{0}\n\nClose the editor and the test server and open it again.",
        "older_exe": "This executable is SA Map Studio version {0}, but this folder already has version {1}, which is newer.\n\nAn old version does not open in a folder of a newer version, so your projects and settings are not damaged. Use the executable of version {1} or newer.",
        "disk_update": "Not enough disk space to update SA Map Studio: {0} MB free are needed.",
        "disk_install": "Not enough disk space to install SA Map Studio: {0} MB free are needed.",
        "updating_to": "Updating to version {0}",
        "first_run": "Preparing the editor for the first time",
        "update_fail": "Could not update SA Map Studio:\n{0}\n\nNothing was changed: the editor will open in the version that was already installed.",
        "install_fail": "Could not prepare SA Map Studio:\n{0}",
    },
    "es": {
        "open": "SA Map Studio ya está abierto.",
        "cant_delete": "No se pudo eliminar {0}",
        "incomplete": "El paquete está incompleto ({0}).",
        "extracting": "Extrayendo: {0}",
        "installing": "Instalando archivos",
        "done": "¡Listo! Abriendo el editor",
        "t_install": "Instalación",
        "t_update": "Actualización",
        "t_incompatible": "Versión incompatible",
        "t_error": "Error",
        "t_install_error": "Error de instalación",
        "close_editor": "Para actualizar SA Map Studio a la versión {0}, cierra el editor abierto y el servidor de pruebas, si está en ejecución. Guarda tu proyecto antes de cerrar.\n\nAbiertos ahora: {1}\n\nDespués de cerrar, haz clic en Reintentar.",
        "no_bundle": "No se encontró el paquete de recursos de SA Map Studio en el ejecutable.",
        "recover_fail": "No se pudo terminar la actualización anterior:\n{0}\n\nCierra el editor y el servidor de pruebas y vuelve a abrirlo.",
        "older_exe": "Este ejecutable es la versión {0} de SA Map Studio, pero esta carpeta ya tiene la versión {1}, que es más nueva.\n\nUna versión antigua no se abre en una carpeta de una versión más nueva, para no dañar tus proyectos y ajustes. Usa el ejecutable de la versión {1} o más nueva.",
        "disk_update": "No hay espacio en disco para actualizar SA Map Studio: se necesitan {0} MB libres.",
        "disk_install": "No hay espacio en disco para instalar SA Map Studio: se necesitan {0} MB libres.",
        "updating_to": "Actualizando a la versión {0}",
        "first_run": "Preparando el editor por primera vez",
        "update_fail": "No se pudo actualizar SA Map Studio:\n{0}\n\nNo se cambió nada: el editor se abrirá en la versión que ya estaba instalada.",
        "install_fail": "No se pudo preparar SA Map Studio:\n{0}",
    },
    "pt": {
        "open": "O SA Map Studio já está aberto.",
        "cant_delete": "Não foi possível apagar {0}",
        "incomplete": "O pacote está incompleto ({0}).",
        "extracting": "Extraindo: {0}",
        "installing": "Instalando arquivos",
        "done": "Concluído! Abrindo o editor",
        "t_install": "Instalação",
        "t_update": "Atualização",
        "t_incompatible": "Versão incompatível",
        "t_error": "Erro",
        "t_install_error": "Erro na instalação",
        "close_editor": "Para atualizar o SA Map Studio para a versão {0}, feche o editor que está aberto e o servidor de testes, se estiver rodando. Salve o seu projeto antes de fechar.\n\nAbertos agora: {1}\n\nDepois de fechar, clique em Tentar novamente.",
        "no_bundle": "O pacote de recursos do SA Map Studio não foi encontrado no executável.",
        "recover_fail": "Não foi possível terminar a atualização anterior:\n{0}\n\nFeche o editor e o servidor de testes e abra de novo.",
        "older_exe": "Este executável é a versão {0} do SA Map Studio, mas esta pasta já está com a versão {1}, que é mais nova.\n\nUma versão antiga não abre numa pasta de versão mais nova, para não estragar os seus projetos e configurações. Use o executável da versão {1} ou mais nova.",
        "disk_update": "Falta espaço em disco para atualizar o SA Map Studio: são necessários {0} MB livres.",
        "disk_install": "Falta espaço em disco para instalar o SA Map Studio: são necessários {0} MB livres.",
        "updating_to": "Atualizando para a versão {0}",
        "first_run": "Preparando o editor pela primeira vez",
        "update_fail": "Não foi possível atualizar o SA Map Studio:\n{0}\n\nNada foi alterado: o editor vai abrir na versão que já estava instalada.",
        "install_fail": "Não foi possível preparar o SA Map Studio:\n{0}",
    },
    "it": {
        "open": "SA Map Studio è già aperto.",
        "cant_delete": "Impossibile eliminare {0}",
        "incomplete": "Il pacchetto è incompleto ({0}).",
        "extracting": "Estrazione: {0}",
        "installing": "Installazione dei file",
        "done": "Fatto! Apertura dell'editor",
        "t_install": "Installazione",
        "t_update": "Aggiornamento",
        "t_incompatible": "Versione incompatibile",
        "t_error": "Errore",
        "t_install_error": "Errore di installazione",
        "close_editor": "Per aggiornare SA Map Studio alla versione {0}, chiudi l'editor aperto e il server di prova, se è in esecuzione. Salva il progetto prima di chiudere.\n\nAperti ora: {1}\n\nDopo averli chiusi, fai clic su Riprova.",
        "no_bundle": "Il pacchetto di risorse di SA Map Studio non è stato trovato nell'eseguibile.",
        "recover_fail": "Impossibile completare l'aggiornamento precedente:\n{0}\n\nChiudi l'editor e il server di prova e riaprilo.",
        "older_exe": "Questo eseguibile è la versione {0} di SA Map Studio, ma questa cartella ha già la versione {1}, più recente.\n\nUna versione vecchia non si apre in una cartella di una versione più recente, per non danneggiare progetti e impostazioni. Usa l'eseguibile della versione {1} o più recente.",
        "disk_update": "Spazio su disco insufficiente per aggiornare SA Map Studio: servono {0} MB liberi.",
        "disk_install": "Spazio su disco insufficiente per installare SA Map Studio: servono {0} MB liberi.",
        "updating_to": "Aggiornamento alla versione {0}",
        "first_run": "Preparazione dell'editor per la prima volta",
        "update_fail": "Impossibile aggiornare SA Map Studio:\n{0}\n\nNon è stato modificato nulla: l'editor si aprirà nella versione già installata.",
        "install_fail": "Impossibile preparare SA Map Studio:\n{0}",
    },
    "fr": {
        "open": "SA Map Studio est déjà ouvert.",
        "cant_delete": "Impossible de supprimer {0}",
        "incomplete": "Le paquet est incomplet ({0}).",
        "extracting": "Extraction : {0}",
        "installing": "Installation des fichiers",
        "done": "Terminé ! Ouverture de l'éditeur",
        "t_install": "Installation",
        "t_update": "Mise à jour",
        "t_incompatible": "Version incompatible",
        "t_error": "Erreur",
        "t_install_error": "Erreur d'installation",
        "close_editor": "Pour mettre à jour SA Map Studio vers la version {0}, fermez l'éditeur ouvert et le serveur de test s'il est lancé. Enregistrez votre projet avant de fermer.\n\nOuverts : {1}\n\nAprès la fermeture, cliquez sur Réessayer.",
        "no_bundle": "Le paquet de ressources de SA Map Studio est introuvable dans l'exécutable.",
        "recover_fail": "Impossible de terminer la mise à jour précédente :\n{0}\n\nFermez l'éditeur et le serveur de test puis rouvrez-le.",
        "older_exe": "Cet exécutable est la version {0} de SA Map Studio, mais ce dossier contient déjà la version {1}, plus récente.\n\nUne ancienne version ne s'ouvre pas dans le dossier d'une version plus récente, pour ne pas abîmer vos projets et réglages. Utilisez l'exécutable de la version {1} ou plus récente.",
        "disk_update": "Espace disque insuffisant pour mettre à jour SA Map Studio : {0} Mo libres requis.",
        "disk_install": "Espace disque insuffisant pour installer SA Map Studio : {0} Mo libres requis.",
        "updating_to": "Mise à jour vers la version {0}",
        "first_run": "Préparation de l'éditeur pour la première fois",
        "update_fail": "Impossible de mettre à jour SA Map Studio :\n{0}\n\nRien n'a été modifié : l'éditeur s'ouvrira dans la version déjà installée.",
        "install_fail": "Impossible de préparer SA Map Studio :\n{0}",
    },
    "de": {
        "open": "SA Map Studio ist bereits geöffnet.",
        "cant_delete": "{0} konnte nicht gelöscht werden",
        "incomplete": "Das Paket ist unvollständig ({0}).",
        "extracting": "Entpacken: {0}",
        "installing": "Dateien werden installiert",
        "done": "Fertig! Der Editor wird geöffnet",
        "t_install": "Installation",
        "t_update": "Aktualisierung",
        "t_incompatible": "Inkompatible Version",
        "t_error": "Fehler",
        "t_install_error": "Installationsfehler",
        "close_editor": "Um SA Map Studio auf Version {0} zu aktualisieren, schließe den geöffneten Editor und den Testserver, falls er läuft. Speichere dein Projekt vor dem Schließen.\n\nJetzt geöffnet: {1}\n\nKlicke nach dem Schließen auf Wiederholen.",
        "no_bundle": "Das Ressourcenpaket von SA Map Studio wurde in der ausführbaren Datei nicht gefunden.",
        "recover_fail": "Die vorherige Aktualisierung konnte nicht abgeschlossen werden:\n{0}\n\nSchließe den Editor und den Testserver und öffne ihn erneut.",
        "older_exe": "Diese ausführbare Datei ist SA Map Studio Version {0}, aber dieser Ordner enthält bereits die neuere Version {1}.\n\nEine alte Version öffnet sich nicht in einem Ordner einer neueren Version, damit deine Projekte und Einstellungen nicht beschädigt werden. Verwende die ausführbare Datei der Version {1} oder neuer.",
        "disk_update": "Nicht genug Speicherplatz, um SA Map Studio zu aktualisieren: {0} MB frei werden benötigt.",
        "disk_install": "Nicht genug Speicherplatz, um SA Map Studio zu installieren: {0} MB frei werden benötigt.",
        "updating_to": "Aktualisierung auf Version {0}",
        "first_run": "Der Editor wird zum ersten Mal vorbereitet",
        "update_fail": "SA Map Studio konnte nicht aktualisiert werden:\n{0}\n\nEs wurde nichts geändert: Der Editor öffnet sich in der bereits installierten Version.",
        "install_fail": "SA Map Studio konnte nicht vorbereitet werden:\n{0}",
    },
    "pl": {
        "open": "SA Map Studio jest już otwarty.",
        "cant_delete": "Nie udało się usunąć {0}",
        "incomplete": "Pakiet jest niekompletny ({0}).",
        "extracting": "Rozpakowywanie: {0}",
        "installing": "Instalowanie plików",
        "done": "Gotowe! Otwieranie edytora",
        "t_install": "Instalacja",
        "t_update": "Aktualizacja",
        "t_incompatible": "Niezgodna wersja",
        "t_error": "Błąd",
        "t_install_error": "Błąd instalacji",
        "close_editor": "Aby zaktualizować SA Map Studio do wersji {0}, zamknij otwarty edytor i serwer testowy, jeśli działa. Zapisz projekt przed zamknięciem.\n\nOtwarte teraz: {1}\n\nPo zamknięciu kliknij Ponów próbę.",
        "no_bundle": "Nie znaleziono pakietu zasobów SA Map Studio w pliku wykonywalnym.",
        "recover_fail": "Nie udało się dokończyć poprzedniej aktualizacji:\n{0}\n\nZamknij edytor i serwer testowy, a potem otwórz go ponownie.",
        "older_exe": "Ten plik wykonywalny to SA Map Studio w wersji {0}, ale ten folder ma już nowszą wersję {1}.\n\nStara wersja nie otwiera się w folderze nowszej wersji, dzięki czemu twoje projekty i ustawienia nie zostaną uszkodzone. Użyj pliku wykonywalnego w wersji {1} lub nowszej.",
        "disk_update": "Za mało miejsca na dysku, aby zaktualizować SA Map Studio: potrzeba {0} MB wolnego miejsca.",
        "disk_install": "Za mało miejsca na dysku, aby zainstalować SA Map Studio: potrzeba {0} MB wolnego miejsca.",
        "updating_to": "Aktualizacja do wersji {0}",
        "first_run": "Przygotowywanie edytora po raz pierwszy",
        "update_fail": "Nie udało się zaktualizować SA Map Studio:\n{0}\n\nNic nie zostało zmienione: edytor otworzy się w już zainstalowanej wersji.",
        "install_fail": "Nie udało się przygotować SA Map Studio:\n{0}",
    },
    "ro": {
        "open": "SA Map Studio este deja deschis.",
        "cant_delete": "Nu s-a putut șterge {0}",
        "incomplete": "Pachetul este incomplet ({0}).",
        "extracting": "Se extrage: {0}",
        "installing": "Se instalează fișierele",
        "done": "Gata! Se deschide editorul",
        "t_install": "Instalare",
        "t_update": "Actualizare",
        "t_incompatible": "Versiune incompatibilă",
        "t_error": "Eroare",
        "t_install_error": "Eroare la instalare",
        "close_editor": "Pentru a actualiza SA Map Studio la versiunea {0}, închide editorul deschis și serverul de test, dacă rulează. Salvează proiectul înainte de a închide.\n\nDeschise acum: {1}\n\nDupă închidere, fă clic pe Reîncercare.",
        "no_bundle": "Pachetul de resurse SA Map Studio nu a fost găsit în executabil.",
        "recover_fail": "Nu s-a putut finaliza actualizarea anterioară:\n{0}\n\nÎnchide editorul și serverul de test și deschide-l din nou.",
        "older_exe": "Acest executabil este versiunea {0} a SA Map Studio, dar acest folder are deja versiunea {1}, mai nouă.\n\nO versiune veche nu se deschide într-un folder al unei versiuni mai noi, ca proiectele și setările tale să nu fie stricate. Folosește executabilul versiunii {1} sau mai noi.",
        "disk_update": "Spațiu insuficient pe disc pentru a actualiza SA Map Studio: sunt necesari {0} MB liberi.",
        "disk_install": "Spațiu insuficient pe disc pentru a instala SA Map Studio: sunt necesari {0} MB liberi.",
        "updating_to": "Actualizare la versiunea {0}",
        "first_run": "Se pregătește editorul pentru prima dată",
        "update_fail": "Nu s-a putut actualiza SA Map Studio:\n{0}\n\nNu s-a schimbat nimic: editorul se va deschide în versiunea deja instalată.",
        "install_fail": "Nu s-a putut pregăti SA Map Studio:\n{0}",
    },
    "hu": {
        "open": "A SA Map Studio már meg van nyitva.",
        "cant_delete": "Nem sikerült törölni: {0}",
        "incomplete": "A csomag hiányos ({0}).",
        "extracting": "Kicsomagolás: {0}",
        "installing": "Fájlok telepítése",
        "done": "Kész! A szerkesztő megnyitása",
        "t_install": "Telepítés",
        "t_update": "Frissítés",
        "t_incompatible": "Nem kompatibilis verzió",
        "t_error": "Hiba",
        "t_install_error": "Telepítési hiba",
        "close_editor": "A SA Map Studio {0} verzióra frissítéséhez zárd be a megnyitott szerkesztőt és a tesztszervert, ha fut. Bezárás előtt mentsd a projektet.\n\nMost megnyitva: {1}\n\nBezárás után kattints az Újra gombra.",
        "no_bundle": "A SA Map Studio erőforráscsomagja nem található a futtatható fájlban.",
        "recover_fail": "Nem sikerült befejezni az előző frissítést:\n{0}\n\nZárd be a szerkesztőt és a tesztszervert, majd nyisd meg újra.",
        "older_exe": "Ez a futtatható fájl a SA Map Studio {0} verziója, de ebben a mappában már az újabb {1} verzió van.\n\nEgy régi verzió nem nyílik meg egy újabb verzió mappájában, így a projektjeid és beállításaid nem sérülnek. Használd a {1} vagy újabb verzió futtatható fájlját.",
        "disk_update": "Nincs elég lemezterület a SA Map Studio frissítéséhez: {0} MB szabad hely szükséges.",
        "disk_install": "Nincs elég lemezterület a SA Map Studio telepítéséhez: {0} MB szabad hely szükséges.",
        "updating_to": "Frissítés a(z) {0} verzióra",
        "first_run": "A szerkesztő első előkészítése",
        "update_fail": "Nem sikerült frissíteni a SA Map Studioót:\n{0}\n\nSemmi sem változott: a szerkesztő a már telepített verzióban nyílik meg.",
        "install_fail": "Nem sikerült előkészíteni a SA Map Studioót:\n{0}",
    },
    "tr": {
        "open": "SA Map Studio zaten açık.",
        "cant_delete": "{0} silinemedi",
        "incomplete": "Paket eksik ({0}).",
        "extracting": "Çıkarılıyor: {0}",
        "installing": "Dosyalar yükleniyor",
        "done": "Tamam! Editör açılıyor",
        "t_install": "Kurulum",
        "t_update": "Güncelleme",
        "t_incompatible": "Uyumsuz sürüm",
        "t_error": "Hata",
        "t_install_error": "Kurulum hatası",
        "close_editor": "SA Map Studio'yu {0} sürümüne güncellemek için açık editörü ve çalışıyorsa test sunucusunu kapat. Kapatmadan önce projeni kaydet.\n\nŞu an açık: {1}\n\nKapattıktan sonra Yeniden dene'ye tıkla.",
        "no_bundle": "SA Map Studio kaynak paketi çalıştırılabilir dosyada bulunamadı.",
        "recover_fail": "Önceki güncelleme tamamlanamadı:\n{0}\n\nEditörü ve test sunucusunu kapatıp yeniden aç.",
        "older_exe": "Bu çalıştırılabilir dosya SA Map Studio {0} sürümü, ancak bu klasörde zaten daha yeni olan {1} sürümü var.\n\nEski bir sürüm daha yeni bir sürümün klasöründe açılmaz; böylece projelerin ve ayarların bozulmaz. {1} veya daha yeni sürümün çalıştırılabilir dosyasını kullan.",
        "disk_update": "SA Map Studio'yu güncellemek için yeterli disk alanı yok: {0} MB boş alan gerekiyor.",
        "disk_install": "SA Map Studio'yu kurmak için yeterli disk alanı yok: {0} MB boş alan gerekiyor.",
        "updating_to": "{0} sürümüne güncelleniyor",
        "first_run": "Editör ilk kez hazırlanıyor",
        "update_fail": "SA Map Studio güncellenemedi:\n{0}\n\nHiçbir şey değiştirilmedi: editör zaten kurulu olan sürümde açılacak.",
        "install_fail": "SA Map Studio hazırlanamadı:\n{0}",
    },
    "id": {
        "open": "SA Map Studio sudah terbuka.",
        "cant_delete": "Tidak bisa menghapus {0}",
        "incomplete": "Paket tidak lengkap ({0}).",
        "extracting": "Mengekstrak: {0}",
        "installing": "Memasang file",
        "done": "Selesai! Membuka editor",
        "t_install": "Instalasi",
        "t_update": "Pembaruan",
        "t_incompatible": "Versi tidak kompatibel",
        "t_error": "Kesalahan",
        "t_install_error": "Kesalahan instalasi",
        "close_editor": "Untuk memperbarui SA Map Studio ke versi {0}, tutup editor yang terbuka dan server uji jika sedang berjalan. Simpan proyek kamu sebelum menutup.\n\nTerbuka sekarang: {1}\n\nSetelah menutup, klik Coba lagi.",
        "no_bundle": "Paket sumber daya SA Map Studio tidak ditemukan di file eksekusi.",
        "recover_fail": "Tidak bisa menyelesaikan pembaruan sebelumnya:\n{0}\n\nTutup editor dan server uji, lalu buka lagi.",
        "older_exe": "File eksekusi ini adalah SA Map Studio versi {0}, tetapi folder ini sudah berisi versi {1} yang lebih baru.\n\nVersi lama tidak dibuka di folder versi yang lebih baru, agar proyek dan pengaturan kamu tidak rusak. Gunakan file eksekusi versi {1} atau yang lebih baru.",
        "disk_update": "Ruang disk tidak cukup untuk memperbarui SA Map Studio: diperlukan {0} MB kosong.",
        "disk_install": "Ruang disk tidak cukup untuk memasang SA Map Studio: diperlukan {0} MB kosong.",
        "updating_to": "Memperbarui ke versi {0}",
        "first_run": "Menyiapkan editor untuk pertama kali",
        "update_fail": "Tidak bisa memperbarui SA Map Studio:\n{0}\n\nTidak ada yang diubah: editor akan dibuka dengan versi yang sudah terpasang.",
        "install_fail": "Tidak bisa menyiapkan SA Map Studio:\n{0}",
    },
    "vi": {
        "open": "SA Map Studio đã được mở.",
        "cant_delete": "Không thể xóa {0}",
        "incomplete": "Gói không đầy đủ ({0}).",
        "extracting": "Đang giải nén: {0}",
        "installing": "Đang cài đặt tệp",
        "done": "Xong! Đang mở trình chỉnh sửa",
        "t_install": "Cài đặt",
        "t_update": "Cập nhật",
        "t_incompatible": "Phiên bản không tương thích",
        "t_error": "Lỗi",
        "t_install_error": "Lỗi cài đặt",
        "close_editor": "Để cập nhật SA Map Studio lên phiên bản {0}, hãy đóng trình chỉnh sửa đang mở và máy chủ thử nghiệm nếu nó đang chạy. Lưu dự án trước khi đóng.\n\nĐang mở: {1}\n\nSau khi đóng, nhấp Thử lại.",
        "no_bundle": "Không tìm thấy gói tài nguyên của SA Map Studio trong tệp thực thi.",
        "recover_fail": "Không thể hoàn tất lần cập nhật trước:\n{0}\n\nHãy đóng trình chỉnh sửa và máy chủ thử nghiệm rồi mở lại.",
        "older_exe": "Tệp thực thi này là SA Map Studio phiên bản {0}, nhưng thư mục này đã có phiên bản {1} mới hơn.\n\nPhiên bản cũ không mở trong thư mục của phiên bản mới hơn, để dự án và cài đặt của bạn không bị hỏng. Hãy dùng tệp thực thi phiên bản {1} hoặc mới hơn.",
        "disk_update": "Không đủ dung lượng đĩa để cập nhật SA Map Studio: cần {0} MB trống.",
        "disk_install": "Không đủ dung lượng đĩa để cài đặt SA Map Studio: cần {0} MB trống.",
        "updating_to": "Đang cập nhật lên phiên bản {0}",
        "first_run": "Đang chuẩn bị trình chỉnh sửa lần đầu",
        "update_fail": "Không thể cập nhật SA Map Studio:\n{0}\n\nKhông có gì bị thay đổi: trình chỉnh sửa sẽ mở bằng phiên bản đã cài.",
        "install_fail": "Không thể chuẩn bị SA Map Studio:\n{0}",
    },
    "ru": {
        "open": "SA Map Studio уже открыт.",
        "cant_delete": "Не удалось удалить {0}",
        "incomplete": "Пакет неполный ({0}).",
        "extracting": "Распаковка: {0}",
        "installing": "Установка файлов",
        "done": "Готово! Открываем редактор",
        "t_install": "Установка",
        "t_update": "Обновление",
        "t_incompatible": "Несовместимая версия",
        "t_error": "Ошибка",
        "t_install_error": "Ошибка установки",
        "close_editor": "Чтобы обновить SA Map Studio до версии {0}, закройте открытый редактор и тестовый сервер, если он запущен. Сохраните проект перед закрытием.\n\nСейчас открыто: {1}\n\nПосле закрытия нажмите «Повторить».",
        "no_bundle": "Пакет ресурсов SA Map Studio не найден в исполняемом файле.",
        "recover_fail": "Не удалось завершить предыдущее обновление:\n{0}\n\nЗакройте редактор и тестовый сервер и откройте его снова.",
        "older_exe": "Этот исполняемый файл — SA Map Studio версии {0}, но в этой папке уже есть более новая версия {1}.\n\nСтарая версия не открывается в папке более новой версии, чтобы ваши проекты и настройки не пострадали. Используйте исполняемый файл версии {1} или новее.",
        "disk_update": "Недостаточно места на диске для обновления SA Map Studio: нужно {0} МБ свободного места.",
        "disk_install": "Недостаточно места на диске для установки SA Map Studio: нужно {0} МБ свободного места.",
        "updating_to": "Обновление до версии {0}",
        "first_run": "Первая подготовка редактора",
        "update_fail": "Не удалось обновить SA Map Studio:\n{0}\n\nНичего не изменено: редактор откроется в уже установленной версии.",
        "install_fail": "Не удалось подготовить SA Map Studio:\n{0}",
    },
    "uk": {
        "open": "SA Map Studio уже відкрито.",
        "cant_delete": "Не вдалося видалити {0}",
        "incomplete": "Пакет неповний ({0}).",
        "extracting": "Розпакування: {0}",
        "installing": "Встановлення файлів",
        "done": "Готово! Відкриваємо редактор",
        "t_install": "Встановлення",
        "t_update": "Оновлення",
        "t_incompatible": "Несумісна версія",
        "t_error": "Помилка",
        "t_install_error": "Помилка встановлення",
        "close_editor": "Щоб оновити SA Map Studio до версії {0}, закрийте відкритий редактор і тестовий сервер, якщо він запущений. Збережіть проєкт перед закриттям.\n\nЗараз відкрито: {1}\n\nПісля закриття натисніть «Повторити».",
        "no_bundle": "Пакет ресурсів SA Map Studio не знайдено у виконуваному файлі.",
        "recover_fail": "Не вдалося завершити попереднє оновлення:\n{0}\n\nЗакрийте редактор і тестовий сервер і відкрийте його знову.",
        "older_exe": "Цей виконуваний файл — SA Map Studio версії {0}, але в цій папці вже є новіша версія {1}.\n\nСтара версія не відкривається в папці новішої версії, щоб ваші проєкти й налаштування не постраждали. Використовуйте виконуваний файл версії {1} або новішої.",
        "disk_update": "Недостатньо місця на диску для оновлення SA Map Studio: потрібно {0} МБ вільного місця.",
        "disk_install": "Недостатньо місця на диску для встановлення SA Map Studio: потрібно {0} МБ вільного місця.",
        "updating_to": "Оновлення до версії {0}",
        "first_run": "Перша підготовка редактора",
        "update_fail": "Не вдалося оновити SA Map Studio:\n{0}\n\nНічого не змінено: редактор відкриється у вже встановленій версії.",
        "install_fail": "Не вдалося підготувати SA Map Studio:\n{0}",
    },
    "bg": {
        "open": "SA Map Studio вече е отворен.",
        "cant_delete": "Не успях да изтрия {0}",
        "incomplete": "Пакетът е непълен ({0}).",
        "extracting": "Разархивиране: {0}",
        "installing": "Инсталиране на файловете",
        "done": "Готово! Отваряне на редактора",
        "t_install": "Инсталиране",
        "t_update": "Обновяване",
        "t_incompatible": "Несъвместима версия",
        "t_error": "Грешка",
        "t_install_error": "Грешка при инсталиране",
        "close_editor": "За да обновите SA Map Studio до версия {0}, затворете отворения редактор и тестовия сървър, ако работи. Запазете проекта си преди затваряне.\n\nОтворени сега: {1}\n\nСлед затваряне щракнете върху Нов опит.",
        "no_bundle": "Пакетът с ресурси на SA Map Studio не е намерен в изпълнимия файл.",
        "recover_fail": "Не успях да завърша предишното обновяване:\n{0}\n\nЗатворете редактора и тестовия сървър и го отворете отново.",
        "older_exe": "Този изпълним файл е SA Map Studio версия {0}, но в тази папка вече има по-новата версия {1}.\n\nСтара версия не се отваря в папка на по-нова версия, за да не се повредят проектите и настройките ви. Използвайте изпълнимия файл на версия {1} или по-нова.",
        "disk_update": "Няма достатъчно място на диска за обновяване на SA Map Studio: нужни са {0} MB свободно място.",
        "disk_install": "Няма достатъчно място на диска за инсталиране на SA Map Studio: нужни са {0} MB свободно място.",
        "updating_to": "Обновяване до версия {0}",
        "first_run": "Първоначална подготовка на редактора",
        "update_fail": "Не успях да обновя SA Map Studio:\n{0}\n\nНищо не е променено: редакторът ще се отвори в вече инсталираната версия.",
        "install_fail": "Не успях да подготвя SA Map Studio:\n{0}",
    },
}
LANGS = tuple(TEXTS)
# Windows primary language (GetUserDefaultUILanguage & 0x3FF) to the editor's code
WINDOWS_LANGS = {0x09: "en", 0x0A: "es", 0x16: "pt", 0x10: "it", 0x0C: "fr", 0x07: "de", 0x15: "pl", 0x18: "ro",
                 0x0E: "hu", 0x1F: "tr", 0x21: "id", 0x2A: "vi", 0x19: "ru", 0x22: "uk", 0x02: "bg"}
_lang_cache = []


def ui_lang():
    """Language chosen in the editor (data/config.json); without a choice, the Windows one; otherwise English."""
    if not _lang_cache:
        code = ""
        try:
            with open(os.path.join(get_base_paths()[2], "data", "config.json"), encoding="utf-8") as f:
                code = str(json.load(f).get("language") or "")
        except Exception:
            pass
        if code not in LANGS and os.name == "nt":
            try:
                import ctypes
                code = WINDOWS_LANGS.get(ctypes.windll.kernel32.GetUserDefaultUILanguage() & 0x3FF, "")
            except Exception:
                code = ""
        _lang_cache.append(code if code in LANGS else "en")
    return _lang_cache[0]


def tr(key, *args):
    return TEXTS[ui_lang()][key].format(*args)


# ---------------------------------------------------------------------------- Windows: instances

_held_mutexes = []


def acquire_mutex(name):
    """Creates the named mutex and keeps it until the process ends. False if another process already has it."""
    if not IS_WINDOWS:
        return True
    try:
        import ctypes
        k = ctypes.windll.kernel32
        k.CreateMutexW.restype = ctypes.c_void_p
        h = k.CreateMutexW(None, False, name)
        already = k.GetLastError() == 183  # ERROR_ALREADY_EXISTS
        if h and already:
            k.CloseHandle(ctypes.c_void_p(h))
        elif h:
            _held_mutexes.append(h)
        return not already
    except Exception:
        return True


def mutex_exists(name):
    if not IS_WINDOWS:
        return False
    try:
        import ctypes
        k = ctypes.windll.kernel32
        k.OpenMutexW.restype = ctypes.c_void_p
        h = k.OpenMutexW(0x00100000, False, name)  # SYNCHRONIZE
        if h:
            k.CloseHandle(ctypes.c_void_p(h))
            return True
    except Exception:
        pass
    return False


def ai_link(pid):
    """Is this process the link of an AI program (sa-map-studio.exe --ai, ai_link.py)? It is the program of the editor, but not an open editor."""
    return mutex_exists("Local\\SAMapStudio.AiLink.%d" % pid)


def close_ai_links(target_dir):
    """Asks the links of the AI programs to close, so that the update can change the program. True when none is left."""
    if not IS_WINDOWS:
        return True
    try:
        import ctypes
        import hashlib
        k = ctypes.windll.kernel32
        k.CreateEventW.restype = ctypes.c_void_p
        place = hashlib.md5(os.path.normcase(os.path.abspath(target_dir)).encode("utf-8")).hexdigest()[:12]
        event = close_ai_links.event = k.CreateEventW(None, True, False, "Local\\SAMapStudio.AiLink.Close." + place)
        k.SetEvent(ctypes.c_void_p(event))
        # (the event stays until the editor opens: a link that an AI program opens again in the middle of the update closes at once)
        for _ in range(50):
            if not processes_in(target_dir, links=True):
                return True
            time.sleep(0.1)
    except Exception:
        pass
    return False


def allow_ai_links():
    """The links of the AI programs may open again. This program stays open as long as the editor, so the event does not end by itself."""
    event = getattr(close_ai_links, "event", None)
    if event:
        import ctypes
        k = ctypes.windll.kernel32
        k.ResetEvent(ctypes.c_void_p(event))
        k.CloseHandle(ctypes.c_void_p(event))
        close_ai_links.event = None


def processes_in(folder, links=False):
    """Processes whose executable is inside the folder (old editor, test server), without the links of the AI programs; links: only these."""
    if not IS_WINDOWS or not os.path.isdir(folder):
        return []
    out = []
    try:
        import ctypes
        from ctypes import wintypes
        k = ctypes.windll.kernel32
        psapi = ctypes.windll.psapi
        k.OpenProcess.restype = wintypes.HANDLE
        pids = (wintypes.DWORD * 8192)()
        needed = wintypes.DWORD()
        if not psapi.EnumProcesses(ctypes.byref(pids), ctypes.sizeof(pids), ctypes.byref(needed)):
            return []
        base = os.path.normcase(os.path.abspath(folder)).rstrip("\\/") + os.sep
        me = os.getpid()
        for pid in pids[:needed.value // ctypes.sizeof(wintypes.DWORD)]:
            if not pid or pid == me:
                continue
            h = k.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
            if not h:
                continue
            try:
                buf = ctypes.create_unicode_buffer(32768)
                size = wintypes.DWORD(32768)
                if k.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size)):
                    if os.path.normcase(buf.value).startswith(base) and ai_link(pid) == links:
                        out.append(os.path.basename(buf.value))
            finally:
                k.CloseHandle(h)
    except Exception:
        pass
    return out


def editor_running(target_dir):
    """Open editor: the current version one has the mutex; the old versions one is found by its process."""
    return mutex_exists(EDITOR_MUTEX) or any(p.lower() == ENGINE_EXE for p in processes_in(target_dir))


def focus_editor():
    """Brings the open editor window to the front. True if it was found."""
    if not IS_WINDOWS:
        return False
    try:
        import ctypes
        u = ctypes.windll.user32
        hwnd = u.FindWindowW(None, WINDOW_TITLE)
        if not hwnd:
            return False
        if u.IsIconic(hwnd):
            u.ShowWindow(hwnd, 9)  # SW_RESTORE
        u.SetForegroundWindow(hwnd)
        return True
    except Exception:
        return False


# ---------------------------------------------------------------------------- messages

def _dialog(kind, title, text):
    try:
        import tkinter as tk
        from tkinter import messagebox
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        try:
            fn = {"info": messagebox.showinfo, "error": messagebox.showerror,
                  "retry": messagebox.askretrycancel, "yesno": messagebox.askyesno}[kind]
            return fn(title, text, parent=root)
        finally:
            root.destroy()
    except Exception:
        return kind == "info"


def show_already_open():
    if not focus_editor():
        _dialog("info", WINDOW_TITLE, tr("open"))


# ---------------------------------------------------------------------------- manifest and versions

def manifest_from_zip(bundle_zip):
    try:
        with zipfile.ZipFile(bundle_zip, "r") as z:
            return json.loads(z.read(ROOT_NAME + "/" + MANIFEST_REL).decode("utf-8"))
    except (KeyError, OSError, ValueError, zipfile.BadZipFile):
        return None


def manifest_installed(target_dir):
    try:
        with open(os.path.join(target_dir, *MANIFEST_REL.split("/")), "r", encoding="utf-8") as f:
            m = json.load(f)
        return m if isinstance(m.get("files"), list) else None
    except (OSError, ValueError, AttributeError):
        return None


def version_tuple(v):
    out = []
    for part in str(v or "0").split("."):
        digits = "".join(ch for ch in part if ch.isdigit())
        out.append(int(digits) if digits else 0)
    return tuple(out)


# ---------------------------------------------------------------------------- files

def _native(base, rel):
    return os.path.join(base, *rel.split("/"))


def _retry(fn, *args, tries=40):
    # Antivirus and indexing hold files for a moment: retries before giving up
    for attempt in range(tries):
        try:
            return fn(*args)
        except PermissionError:
            if attempt == tries - 1:
                raise
            time.sleep(0.25)


def _has_files(folder):
    return any(names for _, _, names in os.walk(folder))


def _drop_empty(folder):
    for d, _, _ in os.walk(folder, topdown=False):
        try:
            os.rmdir(d)
        except OSError:
            pass


def _move(src, dst, split=""):
    """Moves a file or a folder. Windows does not rename a folder with something open anywhere inside it, even a window of File Explorer in one of its
    folders: what is in it then goes piece by piece, which such a window does not stop. split: a file that exists only while the folder is in two halves."""
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if not os.path.isdir(src) or os.path.islink(src):
        return _retry(os.replace, src, dst)
    if not os.path.isdir(dst):
        try:
            return _retry(os.replace, src, dst, tries=8)
        except PermissionError:
            pass
    if split:
        open(split, "w").close()
    _merge(src, dst)
    if split:
        _retry(os.remove, split)


def _merge(src, dst):
    os.makedirs(dst, exist_ok=True)
    for n in os.listdir(src):
        a, b = os.path.join(src, n), os.path.join(dst, n)
        if os.path.isdir(a) and not os.path.islink(a):
            try:
                if not os.path.lexists(b):
                    _retry(os.replace, a, b, tries=2)
                    continue
            except PermissionError:
                pass
            _merge(a, b)
        else:
            _retry(os.replace, a, b)
    _drop_empty(src)


def _remove(path):
    if os.path.isdir(path) and not os.path.islink(path):
        _rmtree(path, files_only=True)
    elif os.path.lexists(path):
        _retry(os.remove, path)


def _rmtree(path, files_only=False):
    """files_only: an empty folder that does not go (it is open in another program) is no error."""
    if not os.path.lexists(path):
        return

    def onerror(func, p, _exc):
        try:
            os.chmod(p, 0o666)
            func(p)
        except OSError:
            pass
    for attempt in range(20):
        shutil.rmtree(path, onerror=onerror)
        if not os.path.lexists(path) or (files_only and not _has_files(path)):
            return
        time.sleep(0.25)
    raise OSError(tr("cant_delete", path))


def _write_journal(exe_dir, data):
    path = os.path.join(exe_dir, JOURNAL_NAME)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f)
        f.flush()
        os.fsync(f.fileno())
    _retry(os.replace, tmp, path)


def _read_journal(exe_dir):
    """The journal of an update that did not finish, or None. One that exists and cannot be read now is an error: without it
    the backup copy would look like a leftover and be deleted."""
    path = os.path.join(exe_dir, JOURNAL_NAME)
    if not os.path.lexists(path):
        return None

    def read():
        with open(path, "rb") as f:
            return f.read()
    try:
        return json.loads(_retry(read).decode("utf-8"))
    except ValueError:
        return None


# Plan operations (each can be undone even if it stopped midway):
#   swapdir  program folder swapped: the old one goes to the backup copy and the new one comes in
#   adddir   program folder that did not exist
#   deldir   program folder that no longer exists
#   replace  package file that already existed
#   add      new package file
#   delete   file from the previous package that is not in this one
SPLIT = ".split"


def _do(op, rel, target, staging, backup):
    t, s, b = _native(target, rel), _native(staging, rel), _native(backup, rel)
    if op in ("swapdir", "replace", "deldir", "delete") and os.path.lexists(t):
        _move(t, b, b + SPLIT)
    if op in ("swapdir", "adddir", "replace", "add"):
        _move(s, t)


def _undo(op, rel, target, backup):
    t, b = _native(target, rel), _native(backup, rel)
    if op in ("adddir", "add"):
        _remove(t)
    elif os.path.lexists(b):
        if os.path.lexists(b + SPLIT):      # stopped with the old folder in two halves: nothing new is in its place yet
            _merge(b, t)
            _retry(os.remove, b + SPLIT)
        else:
            _remove(t)
            _move(b, t, b + SPLIT)


def _prune_empty(target, rels):
    # Folders left empty because the package no longer brings anything into them (never the user's folders)
    keep = {os.path.normcase(os.path.join(target, d)) for d in USER_DIRS} | {os.path.normcase(target)}
    for rel in rels:
        d = os.path.dirname(_native(target, rel))
        while os.path.normcase(d) not in keep and os.path.normcase(d).startswith(os.path.normcase(target)):
            try:
                os.rmdir(d)
            except OSError:
                break
            d = os.path.dirname(d)


def _cleanup(exe_dir, ops=None):
    target = os.path.join(exe_dir, ROOT_NAME)
    if ops:
        _prune_empty(target, [rel for op, rel in ops if op == "delete"])
    _rmtree(os.path.join(exe_dir, BACKUP_NAME))
    _rmtree(os.path.join(exe_dir, STAGING_NAME))
    if os.path.isdir(target):
        for d in USER_DIRS:
            os.makedirs(os.path.join(target, d), exist_ok=True)
    for j in (os.path.join(exe_dir, JOURNAL_NAME + ".tmp"), os.path.join(exe_dir, JOURNAL_NAME)):
        if os.path.lexists(j):
            _retry(os.remove, j)


def _cleanup_done(exe_dir, ops=None):
    """After an update that is already in place. What cannot be deleted now (a file held by the antivirus or by an open window) is
    no reason to keep the editor closed or to say that the update failed: the journal stays, and the next start tries again."""
    try:
        _cleanup(exe_dir, ops)
    except OSError as e:
        print("Leftovers of the update: %s" % e)


def recover(exe_dir):
    """Finishes or undoes an update that stopped midway (error, power failure)."""
    j = _read_journal(exe_dir)
    if j and j.get("state") == "applying":
        target = os.path.join(exe_dir, ROOT_NAME)
        backup = os.path.join(exe_dir, BACKUP_NAME)
        for op, rel in reversed(j.get("ops", [])):
            _undo(op, rel, target, backup)
        _write_journal(exe_dir, {"state": "done", "ops": []})      # all back in place: only the leftovers are missing
        _cleanup_done(exe_dir)
    elif j and j.get("state") == "done":
        _cleanup_done(exe_dir, j.get("ops"))
    else:
        # Extraction interrupted before touching the folder: only the temporary folder is left
        _cleanup_done(exe_dir)
    # A new version downloaded by the editor and never installed (closed midway): the editor downloads it again when asked
    try:
        _rmtree(os.path.join(exe_dir, DOWNLOAD_NAME))
    except OSError:
        pass


def install(bundle_zip, exe_dir, new_manifest, old_manifest, progress):
    """Makes the folder equal to the package, keeping the user data. On error, undoes everything and re-raises the error."""
    target = os.path.join(exe_dir, ROOT_NAME)
    staging = os.path.join(exe_dir, STAGING_NAME)
    backup = os.path.join(exe_dir, BACKUP_NAME)
    _rmtree(staging)
    _rmtree(backup)

    # 1. Extracts separately (the installed folder has not been touched yet)
    with zipfile.ZipFile(bundle_zip, "r") as z:
        infos = [i for i in z.infolist() if not i.is_dir()]
        total = max(1, len(infos))
        for idx, info in enumerate(infos, 1):
            z.extract(info, staging)
            if idx % 25 == 0 or idx == total:
                name = os.path.basename(info.filename)
                progress(idx / total * 80.0, tr("extracting", name if len(name) <= 35 else name[:32]))
    new_root = os.path.join(staging, ROOT_NAME)
    files = list(new_manifest.get("files") or [])
    missing = [f for f in files + [MANIFEST_REL] if not os.path.isfile(_native(new_root, f))]
    if missing:
        raise RuntimeError(tr("incomplete", missing[0]))
    _keep_user_files(target, new_root, old_manifest)

    # 2. Plan
    top = lambda rel: rel.split("/", 1)[0]
    ops = []
    for d in PROGRAM_DIRS:
        if os.path.isdir(os.path.join(new_root, d)):
            ops.append(["swapdir" if os.path.lexists(os.path.join(target, d)) else "adddir", d])
        elif os.path.lexists(os.path.join(target, d)):
            ops.append(["deldir", d])
    new_set = set(files)
    for f in files:
        if top(f) not in PROGRAM_DIRS:
            ops.append(["replace" if os.path.lexists(_native(target, f)) else "add", f])
    for f in (old_manifest or {}).get("files", []):
        if top(f) not in PROGRAM_DIRS and f not in new_set and os.path.isfile(_native(target, f)):
            ops.append(["delete", f])

    # 3. Applies with a journal; any error undoes everything
    _write_journal(exe_dir, {"state": "applying", "ops": ops})
    try:
        for n, (op, rel) in enumerate(ops, 1):
            _do(op, rel, target, new_root, backup)
            if n % 25 == 0 or n == len(ops):
                progress(80.0 + 20.0 * n / len(ops), tr("installing"))
        _write_journal(exe_dir, {"state": "done", "ops": ops})
    except BaseException:
        undone = True
        for op, rel in reversed(ops):
            try:
                _undo(op, rel, target, backup)
            except Exception:
                undone = False
        # Only when everything went back: otherwise the backup copy and the journal stay, and the next start
        # (recover) puts back what is still missing instead of leaving a broken folder
        if undone:
            _write_journal(exe_dir, {"state": "done", "ops": []})
            _cleanup_done(exe_dir)
        raise
    _cleanup_done(exe_dir, ops)


def _user_files(target, old_manifest):
    """Files the user has in test-server, as paths from it: the ones of scriptfiles (the recordings made with /gravar, the street
    nodes) and of models (own models). Not what came in the package nor the map of the last test, which the editor writes."""
    base = os.path.join(target, "test-server")
    packed = {os.path.normcase(f) for f in (old_manifest or {}).get("files") or []}
    for sub in ("scriptfiles", "models"):
        for root, dirs, names in os.walk(os.path.join(base, sub)):
            if os.path.normcase(root) == os.path.normcase(os.path.join(base, "scriptfiles")):
                dirs[:] = [d for d in dirs if d.lower() != "samapstudio"]
            for n in names:
                rel = os.path.relpath(os.path.join(root, n), base)
                if os.path.normcase("test-server/" + rel.replace(os.sep, "/")) not in packed:
                    yield rel


def _keep_user_files(target, new_root, old_manifest):
    """test-server is swapped whole on update: what the user has in it is copied into the new one before the swap."""
    src, dst = os.path.join(target, "test-server"), os.path.join(new_root, "test-server")
    if not os.path.isdir(dst):
        return
    for rel in _user_files(target, old_manifest):
        to = os.path.join(dst, rel)
        if not os.path.lexists(to):
            os.makedirs(os.path.dirname(to), exist_ok=True)
            _retry(shutil.copy2, os.path.join(src, rel), to)


# ---------------------------------------------------------------------------- progress window

def run_with_progress(subtitle, exe_dir, work):
    """Shows the progress window while work(progress) runs. Re-raises the error of work."""
    result = {"error": None}
    try:
        import tkinter as tk
        from tkinter import ttk
    except ImportError:
        work(lambda pct, text: None)
        return

    root = tk.Tk()
    root.title(WINDOW_TITLE + " - " + tr("t_install"))
    root.configure(bg="#1c2228")
    root.resizable(False, False)
    root.protocol("WM_DELETE_WINDOW", lambda: None)  # does not close midway

    frames = []
    for cand in (
        os.path.join(getattr(sys, "_MEIPASS", ""), "launcher_frames"),
        os.path.join(exe_dir, "launcher_frames"),
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "launcher_frames"),
    ):
        if os.path.isdir(cand):
            for i in range(50):
                fp = os.path.join(cand, f"frame_{i:02d}.png")
                if os.path.isfile(fp):
                    try:
                        frames.append(tk.PhotoImage(file=fp))
                    except Exception:
                        pass
            break

    w, h = 440, (295 if frames else 210)
    x = max(0, (root.winfo_screenwidth() - w) // 2)
    y = max(0, (root.winfo_screenheight() - h) // 2)
    root.geometry(f"{w}x{h}+{x}+{y}")
    for icocand in (
        os.path.join(getattr(sys, "_MEIPASS", ""), "icon.ico"),
        os.path.join(exe_dir, "icon.ico"),
        os.path.join(exe_dir, ROOT_NAME, "system", "icon.ico"),
    ):
        if os.path.isfile(icocand):
            try:
                root.iconbitmap(icocand)
                break
            except Exception:
                pass

    style = ttk.Style()
    try:
        style.theme_use("clam")
    except Exception:
        pass
    style.configure("Dark.Horizontal.TProgressbar", troughcolor="#2b333b", background="#f0a630",
                    bordercolor="#1c2228", lightcolor="#f0a630", darkcolor="#f0a630")

    icon_label = None
    if frames:
        icon_label = tk.Label(root, image=frames[0], bg="#1c2228")
        icon_label.pack(pady=(16, 6))
    tk.Label(root, text=WINDOW_TITLE, font=("Segoe UI", 15, "bold"), fg="#e6e2d8", bg="#1c2228").pack(
        pady=(0, 2) if frames else (22, 4))
    tk.Label(root, text=subtitle, font=("Segoe UI", 10), fg="#a8b1b8", bg="#1c2228").pack(pady=(0, 12))
    prog_var = tk.DoubleVar(value=0.0)
    ttk.Progressbar(root, variable=prog_var, maximum=100.0, style="Dark.Horizontal.TProgressbar", length=350).pack(pady=(0, 8))
    status_var = tk.StringVar(value=tr("installing"))
    tk.Label(root, textvariable=status_var, font=("Segoe UI", 9), fg="#7d8892", bg="#1c2228").pack()

    def progress(pct, text):
        def apply():
            prog_var.set(pct)
            status_var.set(f"{text} ({int(pct)}%)")
            if icon_label is not None:
                icon_label.configure(image=frames[min(len(frames) - 1, int(pct / 100.0 * (len(frames) - 1)))])
        root.after(0, apply)

    def worker():
        try:
            work(progress)
            progress(100.0, tr("done"))
            time.sleep(0.4)
        except BaseException as e:  # noqa: B036 - passed on to the main thread
            result["error"] = e
        finally:
            root.after(0, root.destroy)

    threading.Thread(target=worker, daemon=True).start()
    root.mainloop()
    if result["error"] is not None:
        raise result["error"]


# ---------------------------------------------------------------------------- execution

def launch(target_exe, exe_dir):
    try:
        allow_ai_links()
        env = dict(os.environ)
        if getattr(sys, "frozen", False):
            env["SAMAP_LAUNCHER"] = os.path.abspath(sys.executable)  # the editor can then update itself (serve.py)
        proc = subprocess.Popen([target_exe] + sys.argv[1:], cwd=exe_dir, env=env)
        try:
            proc.wait()
        except KeyboardInterrupt:
            proc.terminate()
            proc.wait()
        sys.exit(proc.returncode)
    except Exception:
        sys.exit(1)


def wait_until_closed(target_dir, version):
    """Asks to close the editor and the test server. False if the user cancels."""
    while True:
        open_now = sorted(set(processes_in(target_dir)))
        if mutex_exists(EDITOR_MUTEX) and ENGINE_EXE not in [p.lower() for p in open_now]:
            open_now.insert(0, ENGINE_EXE)
        if not open_now:
            return True
        focus_editor()
        text = tr("close_editor", version, ", ".join(open_now))
        if not _dialog("retry", WINDOW_TITLE + " - " + tr("t_update"), text):
            return False


def main():
    if IS_WINDOWS:
        try:
            import ctypes
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("samapstudio.pro")
        except Exception:
            pass

    exe_dir, res_dir, target_dir, target_exe = get_base_paths()
    after_update = "--after-update" in sys.argv
    sys.argv = [a for a in sys.argv if a != "--after-update"]          # never passed on to the editor

    # The editor writes everything to its own folder. In a protected folder (like GTA's in Program
    # Files) it reopens asking for administrator; in any other folder, it asks for nothing.
    if getattr(sys, "frozen", False) and not dir_writable(target_dir if os.path.isdir(target_dir) else exe_dir):
        if relaunch_as_admin():
            sys.exit(0)

    # Embedded package
    bundle_zip = None
    for cand in (
        os.path.join(res_dir, ROOT_NAME + ".zip"),
        os.path.join(exe_dir, ROOT_NAME + ".zip"),
        os.path.join(exe_dir, "build", ROOT_NAME + ".zip"),
    ):
        if os.path.isfile(cand):
            bundle_zip = cand
            break

    if not bundle_zip:
        if not getattr(sys, "frozen", False):
            print("Launcher em modo de desenvolvimento. Executando serve.py...")
            serve_script = os.path.join(exe_dir, "serve.py")
            proc = subprocess.Popen([sys.executable, serve_script] + sys.argv[1:], cwd=exe_dir)
            try:
                proc.wait()
            except KeyboardInterrupt:
                proc.terminate()
                proc.wait()
            sys.exit(proc.returncode)
        _dialog("error", tr("t_error"), tr("no_bundle"))
        sys.exit(1)

    # One launcher at a time: another one open means the editor is open (or installing). Started by the editor
    # after it downloaded this version (--after-update), it waits for that editor and its launcher to close.
    if after_update:
        deadline = time.time() + 120
        while not acquire_mutex(LAUNCHER_MUTEX):
            if time.time() > deadline:
                sys.exit(0)
            time.sleep(0.5)
        while editor_running(target_dir) and time.time() < deadline:
            time.sleep(0.5)
    elif not acquire_mutex(LAUNCHER_MUTEX):
        show_already_open()
        sys.exit(0)
    # The launcher replaced by an update from inside the editor
    old_copy = os.path.abspath(sys.executable) + ".old"
    for _ in range(20 if after_update else 1):           # its process may take a moment to end after it lets the lock go
        try:
            if getattr(sys, "frozen", False) and os.path.isfile(old_copy):
                os.remove(old_copy)
            break
        except OSError:
            time.sleep(0.25 if after_update else 0)

    try:
        recover(exe_dir)
    except Exception as e:
        _dialog("error", WINDOW_TITLE, tr("recover_fail", e))
        sys.exit(1)

    new_manifest = manifest_from_zip(bundle_zip) or {"version": "0", "build": "", "files": None}
    old_manifest = manifest_installed(target_dir)
    installed = os.path.isfile(target_exe)
    need = (not installed or not old_manifest or not new_manifest.get("build")
            or old_manifest.get("build") != new_manifest.get("build"))

    # Old version in a newer version's folder: neither opens nor installs (projects and settings
    # saved by the new version may not work in the old one)
    if installed and old_manifest and version_tuple(new_manifest.get("version")) < version_tuple(old_manifest.get("version")):
        _dialog("error", WINDOW_TITLE + " - " + tr("t_incompatible"),
                tr("older_exe", new_manifest.get("version"), old_manifest.get("version")))
        sys.exit(1)

    if not need:
        if editor_running(target_dir):
            show_already_open()
            sys.exit(0)
        launch(target_exe, exe_dir)

    version = new_manifest.get("version") or ""
    if not wait_until_closed(target_dir, version):
        sys.exit(0)
    close_ai_links(target_dir)

    # Space: the package is fully extracted before the swap
    need_bytes = int((new_manifest.get("size") or 0) * 1.1) + 64 * 1024 * 1024
    for rel in _user_files(target_dir, old_manifest):
        try:
            need_bytes += os.path.getsize(os.path.join(target_dir, "test-server", rel))
        except OSError:
            pass
    try:
        free = shutil.disk_usage(exe_dir).free
    except OSError:
        free = need_bytes
    if free < need_bytes:
        _dialog("error", WINDOW_TITLE, tr("disk_update" if installed else "disk_install", need_bytes // (1024 * 1024)))
        if installed:
            launch(target_exe, exe_dir)
        sys.exit(1)

    files = new_manifest.get("files")
    subtitle = tr("updating_to", version) if installed else tr("first_run")
    try:
        if files is None:
            # Package without a manifest (should not happen): installs the old way, deleting nothing
            run_with_progress(subtitle, exe_dir, lambda progress: zipfile.ZipFile(bundle_zip).extractall(exe_dir))
        else:
            run_with_progress(subtitle, exe_dir, lambda progress: install(bundle_zip, exe_dir, new_manifest, old_manifest, progress))
    except Exception as e:
        if installed:
            _dialog("error", WINDOW_TITLE, tr("update_fail", e))
            launch(target_exe, exe_dir)
        _dialog("error", tr("t_install_error"), tr("install_fail", e))
        sys.exit(1)

    if not os.path.isfile(target_exe):
        sys.exit(1)
    launch(target_exe, exe_dir)


if __name__ == "__main__":
    main()
