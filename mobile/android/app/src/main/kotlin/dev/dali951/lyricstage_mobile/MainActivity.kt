package dev.dali951.lyricstage_mobile

import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import com.ryanheise.audioservice.AudioServiceActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream

class MainActivity : AudioServiceActivity() {
    private val channelName = "dev.dali951.lyricstage/media_store"
    private val pickAudioReqCode = 47851
    private var pendingPickResult: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "scanAudioFiles" -> {
                        Thread {
                            try {
                                val items = queryAudioFiles()
                                runOnUiThread { result.success(items) }
                            } catch (e: Exception) {
                                runOnUiThread { result.error("SCAN_ERROR", e.message, null) }
                            }
                        }.start()
                    }
                    "saveToMusicFolder" -> {
                        val srcPath = call.argument<String>("sourcePath") ?: ""
                        val fileName = call.argument<String>("fileName") ?: "track.m4a"
                        val mimeType = call.argument<String>("mimeType") ?: "audio/mp4"
                        val title = call.argument<String>("title") ?: ""
                        val artist = call.argument<String>("artist") ?: ""
                        val subFolder = call.argument<String>("subFolder") ?: "LyricStage"
                        Thread {
                            try {
                                val info = saveFileToMusic(srcPath, fileName, mimeType, title, artist, subFolder)
                                runOnUiThread { result.success(info) }
                            } catch (e: Exception) {
                                runOnUiThread { result.error("SAVE_ERROR", e.message, null) }
                            }
                        }.start()
                    }
                    "copyContentUriToFile" -> {
                        val uriStr = call.argument<String>("contentUri") ?: ""
                        val destPath = call.argument<String>("destPath") ?: ""
                        Thread {
                            try {
                                val uri = Uri.parse(uriStr)
                                val dest = File(destPath)
                                dest.parentFile?.mkdirs()
                                contentResolver.openInputStream(uri)?.use { input ->
                                    FileOutputStream(dest).use { output ->
                                        input.copyTo(output)
                                    }
                                } ?: throw IllegalStateException("Cannot open audio URI")
                                runOnUiThread { result.success(dest.length()) }
                            } catch (e: Exception) {
                                runOnUiThread { result.error("COPY_ERROR", e.message, null) }
                            }
                        }.start()
                    }
                    "pickAudioFile" -> {
                        if (pendingPickResult != null) {
                            result.error("BUSY", "File picker already open", null)
                            return@setMethodCallHandler
                        }
                        pendingPickResult = result
                        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "audio/*"
                        }
                        @Suppress("DEPRECATION")
                        startActivityForResult(intent, pickAudioReqCode)
                    }
                    else -> result.notImplemented()
                }
            }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == pickAudioReqCode) {
            val cb = pendingPickResult
            pendingPickResult = null
            if (cb == null) return
            if (resultCode != Activity.RESULT_OK || data?.data == null) {
                cb.success(null)
                return
            }
            val uri = data.data!!
            Thread {
                try {
                    var displayName = "track.mp3"
                    contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                        if (c.moveToFirst()) {
                            val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            if (idx >= 0) displayName = c.getString(idx) ?: displayName
                        }
                    }
                    val safeName = displayName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                    val tmp = File(cacheDir, "ls_pick_${System.currentTimeMillis()}_$safeName")
                    contentResolver.openInputStream(uri)?.use { inp ->
                        FileOutputStream(tmp).use { out -> inp.copyTo(out) }
                    } ?: throw IllegalStateException("Cannot read selected audio file")
                    runOnUiThread {
                        cb.success(mapOf("path" to tmp.absolutePath, "name" to displayName))
                    }
                } catch (e: Exception) {
                    runOnUiThread { cb.error("PICK_ERROR", e.message, null) }
                }
            }.start()
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun queryAudioFiles(): List<Map<String, Any?>> {
        val list = mutableListOf<Map<String, Any?>>()
        val collection = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
        } else {
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
        }

        val cols = mutableListOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.DISPLAY_NAME,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.SIZE,
            MediaStore.Audio.Media.MIME_TYPE,
            MediaStore.Audio.Media.DATE_MODIFIED
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            cols.add(MediaStore.Audio.Media.RELATIVE_PATH)
        } else {
            @Suppress("DEPRECATION")
            cols.add(MediaStore.Audio.Media.DATA)
        }

        val sort = "${MediaStore.Audio.Media.DATE_MODIFIED} DESC"
        contentResolver.query(collection, cols.toTypedArray(), null, null, sort)?.use { cursor ->
            val idIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
            val nameIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)
            val titleIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
            val artistIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
            val durIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
            val sizeIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
            val mimeIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
            val modIdx = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_MODIFIED)
            val relIdx = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                cursor.getColumnIndex(MediaStore.Audio.Media.RELATIVE_PATH)
            } else {
                @Suppress("DEPRECATION")
                cursor.getColumnIndex(MediaStore.Audio.Media.DATA)
            }

            while (cursor.moveToNext()) {
                val id = cursor.getLong(idIdx)
                val size = cursor.getLong(sizeIdx)
                if (size < 16384L) continue // skip tiny UI notification blips < 16 KB
                val displayName = cursor.getString(nameIdx) ?: continue
                val title = cursor.getString(titleIdx) ?: displayName
                val artistRaw = cursor.getString(artistIdx) ?: ""
                val artist = if (artistRaw == "<unknown>") "" else artistRaw
                val durationMs = cursor.getLong(durIdx)
                val mime = cursor.getString(mimeIdx) ?: "audio/mpeg"
                val mod = cursor.getLong(modIdx)
                val relOrData = if (relIdx >= 0) (cursor.getString(relIdx) ?: "") else ""
                val folder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    relOrData.trimEnd('/')
                } else {
                    File(relOrData).parentFile?.name ?: "Storage"
                }
                val contentUri = ContentUris.withAppendedId(collection, id).toString()
                val stableKey = "${folder.lowercase()}/${displayName.lowercase()}::$size"

                list.add(
                    mapOf(
                        "mediaId" to id.toString(),
                        "stableKey" to stableKey,
                        "displayName" to displayName,
                        "title" to title,
                        "artist" to artist,
                        "folder" to folder,
                        "durationMs" to durationMs,
                        "sizeBytes" to size,
                        "mimeType" to mime,
                        "dateModifiedSec" to mod,
                        "contentUri" to contentUri
                    )
                )
            }
        }
        return list
    }

    private fun saveFileToMusic(
        srcPath: String,
        rawFileName: String,
        mimeType: String,
        title: String,
        artist: String,
        subFolder: String
    ): Map<String, String> {
        val src = File(srcPath)
        if (!src.exists()) throw IllegalArgumentException("Source file not found")
        val cleanName = rawFileName.replace(Regex("[<>:\"/\\\\|?*\\x00-\\x1F]"), "_").trim()
        val safeName = if (cleanName.isNotEmpty()) cleanName else "lyricstage_track.m4a"

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val relPath = "${Environment.DIRECTORY_MUSIC}/$subFolder/"
            val values = ContentValues().apply {
                put(MediaStore.Audio.Media.DISPLAY_NAME, safeName)
                put(MediaStore.Audio.Media.MIME_TYPE, mimeType)
                put(MediaStore.Audio.Media.RELATIVE_PATH, relPath)
                put(MediaStore.Audio.Media.IS_MUSIC, 1)
                put(MediaStore.Audio.Media.IS_PENDING, 1)
                if (title.isNotEmpty()) put(MediaStore.Audio.Media.TITLE, title)
                if (artist.isNotEmpty()) put(MediaStore.Audio.Media.ARTIST, artist)
            }
            val collection = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            val inserted = contentResolver.insert(collection, values)
                ?: throw IllegalStateException("MediaStore insert returned null")
            contentResolver.openOutputStream(inserted)?.use { out ->
                FileInputStream(src).use { inp -> inp.copyTo(out) }
            } ?: throw IllegalStateException("Cannot write MediaStore output stream")

            values.clear()
            values.put(MediaStore.Audio.Media.IS_PENDING, 0)
            contentResolver.update(inserted, values, null, null)

            return mapOf(
                "displayPath" to "Music/$subFolder/$safeName",
                "contentUri" to inserted.toString(),
                "fileName" to safeName
            )
        } else {
            @Suppress("DEPRECATION")
            val musicDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC)
            val targetDir = File(musicDir, subFolder)
            targetDir.mkdirs()
            val dest = File(targetDir, safeName)
            FileInputStream(src).use { inp ->
                FileOutputStream(dest).use { out -> inp.copyTo(out) }
            }
            return mapOf(
                "displayPath" to dest.absolutePath,
                "contentUri" to Uri.fromFile(dest).toString(),
                "fileName" to safeName
            )
        }
    }
}
