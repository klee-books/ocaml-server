// runtime/fs-klee.js

//Provides: caml_mount_klee_device
//Requires: MlFakeDevice, MlFakeFile, MlFakeFd
//Requires: caml_make_path, caml_trailing_slash, jsoo_mount_point
//Requires: caml_bytes_of_uint8_array, caml_uint8_array_of_bytes
//Requires: caml_raise_sys_error

class KleeFile extends MlFakeFile {
    constructor(device, path, data) {
        super(data);
        this.device = device;
        this.path = path;
    }

    flush() {
        this.device.vfs.writeFile(
            this.path,
            caml_uint8_array_of_bytes(this.data)
        );
    }

    write(offset, buffer, position, length) {
        const written = super.write(
            offset,
            buffer,
            position,
            length
        );

        this.flush();
        return written;
    }

    truncate(length) {
        super.truncate(length);
        this.flush();
    }
}

class KleeDevice extends MlFakeDevice {
    constructor(root, vfs) {
        super(root);
        this.vfs = vfs;
    }

    path(name) {
        return name || ".";
    }

    exists(name) {
        return this.vfs.exists(this.path(name)) ? 1 : 0;
    }

    filepath_exists(name) {
        return this.vfs.fileExists(this.path(name)) ? 1 : 0;
    }

    is_dir(name) {
        const entry = this.vfs.getEntry(this.path(name));
        return entry?.type === "directory" ? 1 : 0;
    }

    readdir(name) {
        const directory = this.path(name);

        const files = this.vfs
            .getFilenames(directory)
            .map(path => this.vfs.basename(path));

        const directories = this.vfs
            .getDirectoryNames(directory)
            .map(path => this.vfs.basename(path));

        return [...directories, ...files];
    }

    mkdir(name, mode) {
        this.vfs.mkdir(this.path(name), mode);
        return 0;
    }

    rmdir(name) {
        this.vfs.deleteDirectory(this.path(name));
        return 0;
    }

    unlink(name) {
        this.vfs.deleteFile(this.path(name));
        return 0;
    }

    rename(oldName, newName) {
        this.vfs.rename(
            this.path(oldName),
            this.path(newName)
        );
        return 0;
    }

    access(name) {
        if (!this.exists(name)) {
            caml_raise_sys_error(
                this.nm(name) + ": No such file or directory"
            );
        }
        return 0;
    }

    open(name, flags, _permissions, raiseUnix) {
        const path = this.path(name);
        const entry = this.vfs.getEntry(path);

        if (entry?.type === "directory") {
            caml_raise_sys_error(
                this.nm(name) + ": Is a directory"
            );
        }

        if (entry && flags.create && flags.excl) {
            caml_raise_sys_error(
                this.nm(name) + ": File exists"
            );
        }

        if (!entry && !flags.create) {
            caml_raise_sys_error(
                this.nm(name) + ": No such file or directory"
            );
        }

        if (!entry || flags.truncate) {
            this.vfs.writeFile(path, new Uint8Array(0));
        }

        const data = this.vfs.readFile(path);
        const file = new KleeFile(
            this,
            path,
            caml_bytes_of_uint8_array(data)
        );

        return new MlFakeFd(this.nm(name), file, flags);
    }

    truncate(name, length) {
        const path = this.path(name);
        const oldData = this.vfs.readFile(path);
        const newData = new Uint8Array(length);

        newData.set(oldData.subarray(0, length));
        this.vfs.writeFile(path, newData);
        return 0;
    }
}

function caml_mount_klee_device(path, vfs) {
    const components = caml_make_path(path);
    const mountPath = caml_trailing_slash(
        components.join("/")
    );

    const device = new KleeDevice(mountPath, vfs);

    jsoo_mount_point.push({
        path: mountPath,
        device
    });

    return 0;
}