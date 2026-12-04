# Item/inventory compatibility

Read-only DarksTeam sources: Data/lang/kor/item(Kor).txt and shop0..12.txt.
The parser follows zzzitem.cpp OpenItemScript: six numeric prefix columns, quoted
name and group-specific fields. All13 shops use eight columns, including excellent.
Current files contain326 definitions; the client's item.bmd has377. All326 server
definitions exist in the client. A dimension mismatch remains at definition389
(12/5, Satan Wings2); changing reference files is outside this repository's scope.

The bounded items task checks real files, validates the eighth shop field and
compares dimensions with the actual client resource reader. Catalogs remain
external read-only inputs; no original binary or account is imported into Git.
