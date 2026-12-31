(* src/toplevel.ml *)

module Direct = Js_of_ocaml_toplevel_common.Direct
module Js = Js_of_ocaml.Js
module Sys_js = Js_of_ocaml.Sys_js

external mount_klee_device :
  string -> Js.Unsafe.any -> unit
  = "caml_mount_klee_device"

let evaluate (source : Js.js_string Js.t) =
  let source = Js.to_string source in

  let output = Buffer.create 256 in
  let diagnostics = Buffer.create 128 in

  (* Capture output written by the running OCaml program. *)
  Sys_js.set_channel_flusher stdout (fun text ->
    Buffer.add_string output text
  );

  (* Keep compiler and toplevel diagnostics separate. *)
  let formatter = Format.formatter_of_buffer diagnostics in

  (* Suppress interactive value/type summaries. *)
  ignore (Direct.use ~print_outcome:false formatter source);

  Format.pp_print_flush formatter ();
  flush stdout;

  Js.string (
    Buffer.contents output ^
    Buffer.contents diagnostics
  )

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