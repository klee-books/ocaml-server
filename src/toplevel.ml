(* src/toplevel.ml *)

module Js = Js_of_ocaml.Js
module Sys_js = Js_of_ocaml.Sys_js

external mount_klee_device :
  string -> Js.Unsafe.any -> unit
  = "caml_mount_klee_device"

let format_doc doc =
  let buffer = Buffer.create 128 in
  let formatter = Format.formatter_of_buffer buffer in

  Format_doc.Doc.format formatter doc;
  Format.pp_print_flush formatter ();

  Buffer.contents buffer

let js_number value =
  Js.Unsafe.inject (
    Js.number_of_float (float_of_int value)
  )

let js_string value =
  Js.Unsafe.inject (Js.string value)

let js_null =
  Js.Unsafe.inject Js.null

let js_field name value =
  (name, value)

let js_location location =
  if Location.is_none location then
    [|
      js_field "sourceFile" js_null;
      js_field "startLine" js_null;
      js_field "startPosition" js_null;
      js_field "endLine" js_null;
      js_field "endPosition" js_null;
    |]
  else
    let start = location.Location.loc_start in
    let finish = location.Location.loc_end in

    [|
      js_field "sourceFile" (
        js_string start.Lexing.pos_fname
      );
      js_field "startLine" (
        js_number start.Lexing.pos_lnum
      );
      js_field "startPosition" (
        js_number (
          start.Lexing.pos_cnum -
          start.Lexing.pos_bol
        )
      );
      js_field "endLine" (
        js_number finish.Lexing.pos_lnum
      );
      js_field "endPosition" (
        js_number (
          finish.Lexing.pos_cnum -
          finish.Lexing.pos_bol
        )
      );
    |]

let js_error report =
  let explanation =
    List.map
      (fun message -> format_doc message.Location.txt)
      report.Location.sub
    |> String.concat "\n"
  in

  let explanation =
    match report.Location.footnote with
    | None -> explanation
    | Some footnote ->
        let footnote = format_doc footnote in
        if explanation = "" then footnote
        else explanation ^ "\n" ^ footnote
  in

  let location =
    js_location report.Location.main.Location.loc
    |> Array.to_list
  in

  Js.Unsafe.obj (
    Array.of_list (
      [
        js_field "errorCode" js_null;
        js_field "message" (
          js_string (
            format_doc report.Location.main.Location.txt
          )
        );
        js_field "explanation" (
          js_string explanation
        );
      ]
      @ location
    )
  )

let evaluate print_outcome
    (filename : Js.js_string Js.t)
    (source : Js.js_string Js.t) =

  let filename = Js.to_string filename in
  let source = Js.to_string source in

  let output = Buffer.create 256 in
  let reports = ref [] in
  let unknown_error = ref None in

  Sys_js.set_channel_flusher stdout (fun text ->
    Buffer.add_string output text
  );

  let previous_report_printer =
    !Location.report_printer
  in

  let capture_report_printer () =
    let printer = previous_report_printer () in

    {
      printer with

      pp = (fun self formatter report ->
        match report.Location.kind with
        | Location.Report_error ->
            reports := report :: !reports

        | _ ->
            printer.Location.pp self formatter report
      );
    }
  in

  let run () =
    let lexbuf = Lexing.from_string source in

    Location.init lexbuf filename;
    Location.input_lexbuf := None;

    try
      List.iter
        (fun phrase ->
          if not (
            Toploop.execute_phrase
              print_outcome
              Format.std_formatter
              phrase
          ) then
            raise Exit
          else
            Format.pp_print_flush
              Format.std_formatter ()
        )
        (List.map
          Js_of_ocaml_toplevel_common.Ppx.preprocess_phrase
          (!Toploop.parse_use_file lexbuf));

      flush_all ()

    with
    | Exit ->
        flush_all ()

    | exception_value ->
        flush_all ();

        match Location.error_of_exn exception_value with
        | Some (`Ok report) ->
            Location.print_report
              Format.err_formatter report

        | Some `Already_displayed ->
            ()

        | None ->
            unknown_error :=
              Some (Printexc.to_string exception_value)
  in

  Location.report_printer := capture_report_printer;

  Fun.protect
    ~finally:(fun () ->
      Location.report_printer :=
        previous_report_printer
    )
    run;

  flush stdout;

  let reports =
    List.rev !reports
    |> List.map js_error
    |> Array.of_list
  in

  let errors = Js.array reports in

  let errors =
    match !unknown_error with
    | None -> errors
    | Some message ->
        let unknown =
          Js.Unsafe.obj [|
            js_field "errorCode" js_null;
            js_field "message" (js_string message);
            js_field "explanation" (js_string "");
            js_field "sourceFile" (
              let source_file =
                report.Location.main.Location.loc
                  .Location.loc_start.Lexing.pos_fname
              in
              let source_file =
                if source_file = "" then !Location.input_name
                else source_file
              in
              if source_file = "" || source_file = "=stdin" then
                js_null
              else
                js_string source_file
            );
            js_field "startLine" js_null;
            js_field "startPosition" js_null;
            js_field "endLine" js_null;
            js_field "endPosition" js_null;
          |]
        in

        Js.array (
          Array.append reports [| unknown |]
        )
  in

  Js.Unsafe.obj [|
    js_field "output" (
      js_string (Buffer.contents output)
    );
    js_field "errorReport" (
      Js.Unsafe.inject errors
    );
  |]

let mount (path : Js.js_string Js.t) =
  let path = Js.to_string path in

  let vfs =
    Js.Unsafe.get Js.Unsafe.global "kleeVfs"
  in

  mount_klee_device path vfs;
  Topdirs.dir_directory path

let () =
  Js_of_ocaml_toplevel_common.Direct.initialize ();

  Js.Unsafe.set Js.Unsafe.global
    "kleeOcamlEvaluate"
    (Js.Unsafe.callback_with_arity 2
      (evaluate false));

  Js.Unsafe.set Js.Unsafe.global
    "kleeOcamlEvaluateRepl"
    (Js.Unsafe.callback_with_arity 2
      (evaluate true));

  Js.Unsafe.set Js.Unsafe.global
    "kleeOcamlMountVfs"
    (Js.wrap_callback mount)