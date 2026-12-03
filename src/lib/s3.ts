import { S3 } from "@aws-sdk/client-s3";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import https from "node:https";
import { getSetting } from "@/lib/settings";

interface S3Config {
  endpoint: string;
  region: string;
  accessKey: string;
  secretKey: string;
  bucket: string;
}

let s3ConfigCache: S3Config | null = null;
let s3ConfigCachedAt = 0;
const S3_CONFIG_TTL_MS = 5 * 60 * 1000;

// getPresignedUrl() is on the hot path for every track load/skip — cache the
// resolved settings (in-memory, per server process) instead of hitting the DB
// for all 5 settings on every single call.
async function getS3Config(): Promise<S3Config> {
  if (s3ConfigCache && Date.now() - s3ConfigCachedAt < S3_CONFIG_TTL_MS) {
    return s3ConfigCache;
  }

  const [endpoint, region, accessKey, secretKey, bucket] = await Promise.all([
    getSetting("S3_ENDPOINT"),
    getSetting("AWS_REGION"),
    getSetting("S3_ACCESS_KEY"),
    getSetting("S3_SECRET_KEY"),
    getSetting("S3_BUCKET"),
  ]);

  s3ConfigCache = {
    endpoint: endpoint || process.env.S3_ENDPOINT || "",
    region: region || process.env.S3_REGION || "auto",
    accessKey: accessKey || process.env.S3_ACCESS_KEY || "",
    secretKey: secretKey || process.env.S3_SECRET_KEY || "",
    bucket: bucket || process.env.S3_BUCKET || "melodiq-tracks",
  };
  s3ConfigCachedAt = Date.now();
  return s3ConfigCache;
}

export async function uploadToS3(
  key: string,
  body: Buffer | Uint8Array,
  contentType = "audio/mpeg"
) {
  const endpoint = (await getSetting("S3_ENDPOINT")) || process.env.S3_ENDPOINT || "";
  const region = (await getSetting("AWS_REGION")) || process.env.S3_REGION || "auto";
  const accessKey = (await getSetting("S3_ACCESS_KEY")) || process.env.S3_ACCESS_KEY || "";
  const secretKey = (await getSetting("S3_SECRET_KEY")) || process.env.S3_SECRET_KEY || "";
  const bucket = (await getSetting("S3_BUCKET")) || process.env.S3_BUCKET || "melodiq-tracks";

  const s3 = new S3({
    endpoint: endpoint || undefined,
    region,
    credentials: {
      accessKeyId: accessKey,
      secretAccessKey: secretKey,
    },
    forcePathStyle: true,
    requestHandler: new NodeHttpHandler({
      httpsAgent: new https.Agent({
        rejectUnauthorized: false,
      }),
    }),
  });

  await s3.putObject({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentType: contentType,
  });
  return key;
}

export async function getPresignedUrl(key: string, expiresIn = 3600) {
  const { endpoint, region, accessKey, secretKey, bucket } = await getS3Config();

  const s3 = new S3({
    endpoint: endpoint || undefined,
    region,
    credentials: {
      accessKeyId: accessKey,
      secretAccessKey: secretKey,
    },
    forcePathStyle: true,
    requestHandler: new NodeHttpHandler({
      httpsAgent: new https.Agent({
        rejectUnauthorized: false,
      }),
    }),
  });

  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  });
  return getSignedUrl(s3, command, { expiresIn });
}

export async function downloadFromS3(key: string): Promise<Buffer> {
  const endpoint = (await getSetting("S3_ENDPOINT")) || process.env.S3_ENDPOINT || "";
  const region = (await getSetting("AWS_REGION")) || process.env.S3_REGION || "auto";
  const accessKey = (await getSetting("S3_ACCESS_KEY")) || process.env.S3_ACCESS_KEY || "";
  const secretKey = (await getSetting("S3_SECRET_KEY")) || process.env.S3_SECRET_KEY || "";
  const bucket = (await getSetting("S3_BUCKET")) || process.env.S3_BUCKET || "melodiq-tracks";

  const s3 = new S3({
    endpoint: endpoint || undefined,
    region,
    credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
    forcePathStyle: true,
    requestHandler: new NodeHttpHandler({
      httpsAgent: new https.Agent({ rejectUnauthorized: false }),
    }),
  });

  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function deleteFromS3(key: string) {
  const endpoint = (await getSetting("S3_ENDPOINT")) || process.env.S3_ENDPOINT || "";
  const region = (await getSetting("AWS_REGION")) || process.env.S3_REGION || "auto";
  const accessKey = (await getSetting("S3_ACCESS_KEY")) || process.env.S3_ACCESS_KEY || "";
  const secretKey = (await getSetting("S3_SECRET_KEY")) || process.env.S3_SECRET_KEY || "";
  const bucket = (await getSetting("S3_BUCKET")) || process.env.S3_BUCKET || "melodiq-tracks";

  const s3 = new S3({
    endpoint: endpoint || undefined,
    region,
    credentials: {
      accessKeyId: accessKey,
      secretAccessKey: secretKey,
    },
    forcePathStyle: true,
    requestHandler: new NodeHttpHandler({
      httpsAgent: new https.Agent({
        rejectUnauthorized: false,
      }),
    }),
  });

  const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
  await s3.send(new DeleteObjectCommand({
    Bucket: bucket,
    Key: key,
  }));
}

export interface S3ObjectInfo {
  key: string;
  size: number;
  lastModified: Date | null;
}

/**
 * Lists every object under a prefix. Only the cleanup scripts need this, so it
 * lives beside the rest of the storage plumbing rather than in its own module.
 * Paginates on the continuation token because a bucket listing is capped at
 * 1000 keys per call.
 */
export async function listS3Objects(prefix: string): Promise<S3ObjectInfo[]> {
  const { endpoint, region, accessKey, secretKey, bucket } = await getS3Config();

  const s3 = new S3({
    endpoint: endpoint || undefined,
    region,
    credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
    forcePathStyle: true,
    requestHandler: new NodeHttpHandler({
      httpsAgent: new https.Agent({ rejectUnauthorized: false }),
    }),
  });

  const { ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const objects: S3ObjectInfo[] = [];
  let token: string | undefined;

  do {
    const page = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: token,
      })
    );
    for (const item of page.Contents ?? []) {
      if (!item.Key) continue;
      objects.push({
        key: item.Key,
        size: item.Size ?? 0,
        lastModified: item.LastModified ?? null,
      });
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);

  return objects;
}
