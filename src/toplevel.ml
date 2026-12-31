(* src/toplevel.ml *)

module Direct = Js_of_ocaml_toplevel_common.Direct
module Js = Js_of_ocaml.Js

external mount_klee_device :
  string -> Js.Unsafe.any -> unit
  = "caml_mount_klee_device"

let evaluate (source : Js.js_string Js.t) =
  let source = Js.to_string source in
  let buffer = Buffer.create 256 in
  let formatter = Format.formatter_of_buffer buffer in

  ignore (Direct.use ~print_outcome:true formatter source);
  Format.pp_print_flush formatter ();

  Js.string (Buffer.contents buffer)

let mount (path : Js.js_string Js.t) =
  let path = Js.to_string path in
  let vfs =
    Js.Unsafe.get Js.Unsafe.global "kleeVfs"
  in

  mount_klee_device path vfs;
  Topdirs.dir_directory path

let () =
  Direct.initialize ();

  Js.Unsafe.set Js.Unsafe.global
    "kleeOcamlEvaluate"
    (Js.wrap_callback evaluate);

  Js.Unsafe.set Js.Unsafe.global
    "kleeOcamlMountVfs"
    (Js.wrap_callback mount)