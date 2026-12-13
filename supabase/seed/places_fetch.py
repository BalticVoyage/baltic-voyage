import pyarrow.fs as pafs, pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.parquet as pq, sys, time
fs=pafs.S3FileSystem(anonymous=True, region="us-west-2")
base="overturemaps-us-west-2/release/2026-11-18.0/theme=places/type=place"
d=ds.dataset(base, filesystem=fs, format="parquet")
f=(pc.field("bbox","xmin")>=9.0)&(pc.field("bbox","xmax")<=30.5)&(pc.field("bbox","ymin")>=53.5)&(pc.field("bbox","ymax")<=61.5)
t0=time.time()
tbl=d.to_table(columns={"id":pc.field("id"),"name":pc.field("names","primary"),"cat":pc.field("basic_category"),"tax":pc.field("taxonomy","primary"),
  "x":pc.field("bbox","xmin"),"y":pc.field("bbox","ymin"),"conf":pc.field("confidence")}, filter=f)
pq.write_table(tbl, sys.argv[1])
print(tbl.num_rows, time.time()-t0)
