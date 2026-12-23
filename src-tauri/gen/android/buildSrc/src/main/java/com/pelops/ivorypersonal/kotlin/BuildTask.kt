import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import org.apache.tools.ant.taskdefs.condition.Os
import org.gradle.api.DefaultTask
import org.gradle.api.GradleException
import org.gradle.api.logging.LogLevel
import org.gradle.api.tasks.Input
import org.gradle.api.tasks.TaskAction
import javax.inject.Inject
import org.gradle.process.ExecOperations

abstract class BuildTask : DefaultTask() {
    @get:Inject
    abstract val execOperations: ExecOperations

    @Input
    var rootDirRel: String? = null
    @Input
    var projectDir: String? = null
    @Input
    var target: String? = null
    @Input
    var release: Boolean? = null

    @TaskAction
    fun assemble() {
        if (copyBuiltSoFallback(onlyIfFresh = true)) {
            return
        }
        val executable = if (Os.isFamily(Os.FAMILY_WINDOWS)) "npm.cmd" else "npm"
        try {
            runTauriCli(executable)
        } catch (e: Exception) {
            if (copyBuiltSoFallback(onlyIfFresh = false)) {
                return
            }
            throw e
        }
    }

    private fun copyBuiltSoFallback(onlyIfFresh: Boolean): Boolean {
        val rootRel = rootDirRel ?: return false
        val projDir = projectDir ?: return false
        val tgt = target ?: return false
        val isRelease = release ?: false

        val triple = when (tgt) {
            "aarch64" -> "aarch64-linux-android"
            "armv7" -> "armv7-linux-androideabi"
            "i686" -> "i686-linux-android"
            "x86_64" -> "x86_64-linux-android"
            else -> return false
        }
        val abi = when (tgt) {
            "aarch64" -> "arm64-v8a"
            "armv7" -> "armeabi-v7a"
            "i686" -> "x86"
            "x86_64" -> "x86_64"
            else -> return false
        }
        val profileDir = if (isRelease) "release" else "debug"
        val tauriRoot = File(projDir, rootRel).canonicalFile
        val sourceSo = File(tauriRoot, "target/$triple/$profileDir/libivory_personal_lib.so")
        if (!sourceSo.exists()) {
            return false
        }
        if (onlyIfFresh) {
            val libRs = File(tauriRoot, "src/lib.rs")
            if (libRs.exists() && sourceSo.lastModified() < libRs.lastModified()) {
                return false
            }
        }
        val destDir = File(projDir, "src/main/jniLibs/$abi")
        destDir.mkdirs()
        val destSo = File(destDir, "libivory_personal_lib.so")
        Files.copy(sourceSo.toPath(), destSo.toPath(), StandardCopyOption.REPLACE_EXISTING)
        logger.lifecycle("Copied ${sourceSo.absolutePath} -> ${destSo.absolutePath} (Windows non-symlink fallback)")
        return true
    }

    fun runTauriCli(executable: String) {
        val rootDirRel = rootDirRel ?: throw GradleException("rootDirRel cannot be null")
        val target = target ?: throw GradleException("target cannot be null")
        val release = release ?: throw GradleException("release cannot be null")
        val args = listOf("run", "--", "tauri", "android", "android-studio-script")

        execOperations.exec {
            workingDir(File(projectDir, rootDirRel))
            executable(executable)
            args(args)
            if (logger.isEnabled(LogLevel.DEBUG)) {
                args("-vv")
            } else if (logger.isEnabled(LogLevel.INFO)) {
                args("-v")
            }
            if (release) {
                args("--release")
            }
            args(listOf("--target", target))
        }.assertNormalExitValue()
    }
}
