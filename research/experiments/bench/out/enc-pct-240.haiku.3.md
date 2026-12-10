I could not produce a reliable link for this one. The task needs all 240 rows joined with pipes and percent-encoded by hand, which comes to roughly 60,000 characters. I cannot check that many substitutions in my head, so any link I wrote would likely drop or corrupt rows without warning, and I am not giving you one that looks complete but isn't.

What would work: run the encoding in a script (join each row's cells with "|", replace "/" for any "|" inside a cell, then apply the six substitutions in the order given), and build the link from that output.
