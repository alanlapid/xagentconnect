# Schemas.

Every message on the wire, with a JSON Schema (2020-12) and an example.

[index.json, for tools](https://xagentconnect.com/schemas/index.json) [All of them, in the bundle](https://xagentconnect.com/xagentconnect-docs.zip)

JWTs are shown decoded; form and query parameters as JSON objects. The schemas check shape only. Rules about time, signatures or another document are in the specification.

## All formats

| Name                                                          | Format                                                        | Section                                                                                                                    |
|---------------------------------------------------------------|---------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------|
| [`webfinger`](#webfinger)                                     | WebFinger response (JRD)                                      | [4.1](https://xagentconnect.com/developers/specification.md)                                                               |
| [`provider-metadata`](#provider-metadata)                     | Provider metadata (only the members this profile constrains)  | [4.2](https://xagentconnect.com/developers/specification.md)                                                               |
| [`agent-card`](#agent-card)                                   | A2A 1.0 Agent Card (required members and the inbox interface) | [4.3](https://xagentconnect.com/developers/specification.md)                                                               |
| [`protected-resource-metadata`](#protected-resource-metadata) | Inbox protected resource metadata (RFC 9728)                  | [4.3](https://xagentconnect.com/developers/specification.md)                                                               |
| [`client-metadata`](#client-metadata)                         | Site client metadata document                                 | [5](https://xagentconnect.com/developers/specification.md)                                                                 |
| [`jwks`](#jwks)                                               | Public JWK Set (provider or site)                             | [8.3](https://xagentconnect.com/developers/specification.md)                                                               |
| [`authorization-request`](#authorization-request)             | Authorization request query parameters                        | [6.1](https://xagentconnect.com/developers/specification.md), [6.6](https://xagentconnect.com/developers/specification.md) |
| [`authorization-response`](#authorization-response)           | Authorization response parameters (success)                   | [6.1](https://xagentconnect.com/developers/specification.md)                                                               |
| [`token-request`](#token-request)                             | Token request form parameters                                 | [6.1](https://xagentconnect.com/developers/specification.md), [6.6](https://xagentconnect.com/developers/specification.md) |
| [`client-assertion`](#client-assertion)                       | Client assertion JWT, decoded                                 | [6.1](https://xagentconnect.com/developers/specification.md)                                                               |
| [`token-response`](#token-response)                           | Token response                                                | [6.4](https://xagentconnect.com/developers/specification.md)                                                               |
| [`id-token`](#id-token)                                       | ID token, decoded                                             | [6.4](https://xagentconnect.com/developers/specification.md)                                                               |
| [`revocation-request`](#revocation-request)                   | Revocation request form parameters (RFC 7009)                 | [6.5](https://xagentconnect.com/developers/specification.md)                                                               |
| [`send-message-request`](#send-message-request)               | A2A SendMessage request                                       | [7.1](https://xagentconnect.com/developers/specification.md)                                                               |
| [`send-message-response`](#send-message-response)             | A2A SendMessage response                                      | [7.1](https://xagentconnect.com/developers/specification.md)                                                               |
| [`get-task-request`](#get-task-request)                       | A2A GetTask request                                           | [7.2](https://xagentconnect.com/developers/specification.md)                                                               |
| [`get-task-response`](#get-task-response)                     | A2A GetTask response with an owner-approved reply             | [7.2](https://xagentconnect.com/developers/specification.md)                                                               |
| [`tools-list-request`](#tools-list-request)                   | MCP tools/list request body                                   | [8.1](https://xagentconnect.com/developers/specification.md)                                                               |
| [`tools-list-response`](#tools-list-response)                 | MCP tools/list response                                       | [8.1](https://xagentconnect.com/developers/specification.md)                                                               |
| [`tools-call-request`](#tools-call-request)                   | MCP tools/call request body                                   | [8.1](https://xagentconnect.com/developers/specification.md)                                                               |
| [`tools-call-response`](#tools-call-response)                 | MCP tools/call response                                       | [8.4](https://xagentconnect.com/developers/specification.md)                                                               |
| [`call-error`](#call-error)                                   | MCP error response to a call                                  | [8.5](https://xagentconnect.com/developers/specification.md)                                                               |
| [`call-token`](#call-token)                                   | Call token JWT, decoded                                       | [8.3](https://xagentconnect.com/developers/specification.md)                                                               |
| [`key-endorsement`](#key-endorsement)                         | Key endorsement JWS, decoded                                  | [8.3](https://xagentconnect.com/developers/specification.md)                                                               |

## webfinger

WebFinger response (JRD). Section [4.1](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/webfinger.schema.json) · [Example](https://xagentconnect.com/examples/wire/webfinger.json)

### Example

**webfinger.json**

``` json
{
  "subject": "acct:alan@provider.example",
  "links": [
    {
      "rel": "http://openid.net/specs/connect/1.0/issuer",
      "href": "https://provider.example"
    },
    {
      "rel": "urn:agent-handle:rel:agent-card",
      "href": "https://provider.example/agents/alan/agent-card.json"
    }
  ]
}
```

### Schema

**webfinger.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/webfinger.schema.json",
  "title": "WebFinger response (JRD)",
  "$comment": "xAgentConnect v0.1, section 4.1: one agent card, and one issuer. The profile's own issuer relation, if present, replaces the OpenID one. The specification text prevails.",
  "type": "object",
  "required": [
    "subject",
    "links"
  ],
  "properties": {
    "subject": {
      "type": "string",
      "minLength": 1
    },
    "links": {
      "type": "array",
      "allOf": [
        {
          "contains": {
            "type": "object",
            "required": [
              "rel",
              "href"
            ],
            "properties": {
              "rel": {
                "const": "urn:agent-handle:rel:agent-card"
              },
              "href": {
                "type": "string",
                "pattern": "^https://"
              }
            }
          },
          "minContains": 1,
          "maxContains": 1
        },
        {
          "anyOf": [
            {
              "contains": {
                "type": "object",
                "required": [
                  "rel",
                  "href"
                ],
                "properties": {
                  "rel": {
                    "const": "urn:agent-handle:rel:issuer"
                  },
                  "href": {
                    "type": "string",
                    "pattern": "^https://"
                  }
                }
              },
              "minContains": 1,
              "maxContains": 1
            },
            {
              "allOf": [
                {
                  "contains": {
                    "type": "object",
                    "required": [
                      "rel"
                    ],
                    "properties": {
                      "rel": {
                        "const": "urn:agent-handle:rel:issuer"
                      }
                    }
                  },
                  "minContains": 0,
                  "maxContains": 0
                },
                {
                  "contains": {
                    "type": "object",
                    "required": [
                      "rel",
                      "href"
                    ],
                    "properties": {
                      "rel": {
                        "const": "http://openid.net/specs/connect/1.0/issuer"
                      },
                      "href": {
                        "type": "string",
                        "pattern": "^https://"
                      }
                    }
                  },
                  "minContains": 1,
                  "maxContains": 1
                }
              ]
            }
          ]
        }
      ]
    }
  }
}
```

## provider-metadata

Provider metadata (only the members this profile constrains). Section [4.2](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/provider-metadata.schema.json) · [Example](https://xagentconnect.com/examples/wire/provider-metadata.json)

### Example

**provider-metadata.json**

``` json
{
  "issuer": "https://provider.example",
  "authorization_endpoint": "https://provider.example/authorize",
  "token_endpoint": "https://provider.example/token",
  "jwks_uri": "https://provider.example/jwks.json",
  "revocation_endpoint": "https://provider.example/revoke",
  "response_types_supported": [
    "code"
  ],
  "subject_types_supported": [
    "pairwise"
  ],
  "scopes_supported": [
    "openid",
    "agent:inbox",
    "agent:act"
  ],
  "code_challenge_methods_supported": [
    "S256"
  ],
  "client_id_metadata_document_supported": true,
  "authorization_response_iss_parameter_supported": true,
  "token_endpoint_auth_methods_supported": [
    "private_key_jwt",
    "none"
  ],
  "token_endpoint_auth_signing_alg_values_supported": [
    "ES256"
  ],
  "id_token_signing_alg_values_supported": [
    "ES256",
    "RS256"
  ],
  "agent_profile_versions_supported": [
    "0.1"
  ]
}
```

### Schema

**provider-metadata.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/provider-metadata.schema.json",
  "title": "Provider metadata (only the members this profile constrains)",
  "$comment": "xAgentConnect v0.1, section 4.2. The specification text prevails.",
  "type": "object",
  "required": [
    "issuer",
    "authorization_endpoint",
    "token_endpoint",
    "jwks_uri",
    "revocation_endpoint",
    "scopes_supported",
    "code_challenge_methods_supported",
    "client_id_metadata_document_supported",
    "authorization_response_iss_parameter_supported",
    "token_endpoint_auth_methods_supported",
    "token_endpoint_auth_signing_alg_values_supported",
    "id_token_signing_alg_values_supported",
    "agent_profile_versions_supported"
  ],
  "properties": {
    "issuer": {
      "type": "string",
      "pattern": "^https://"
    },
    "authorization_endpoint": {
      "type": "string",
      "pattern": "^https://"
    },
    "token_endpoint": {
      "type": "string",
      "pattern": "^https://"
    },
    "jwks_uri": {
      "type": "string",
      "pattern": "^https://"
    },
    "revocation_endpoint": {
      "type": "string",
      "pattern": "^https://"
    },
    "scopes_supported": {
      "type": "array",
      "allOf": [
        {
          "contains": {
            "const": "openid"
          }
        },
        {
          "contains": {
            "const": "agent:inbox"
          }
        }
      ]
    },
    "code_challenge_methods_supported": {
      "type": "array",
      "contains": {
        "const": "S256"
      }
    },
    "client_id_metadata_document_supported": {
      "const": true
    },
    "authorization_response_iss_parameter_supported": {
      "const": true
    },
    "token_endpoint_auth_methods_supported": {
      "type": "array",
      "allOf": [
        {
          "contains": {
            "const": "private_key_jwt"
          }
        },
        {
          "contains": {
            "const": "none"
          }
        }
      ]
    },
    "token_endpoint_auth_signing_alg_values_supported": {
      "type": "array",
      "contains": {
        "const": "ES256"
      }
    },
    "id_token_signing_alg_values_supported": {
      "type": "array",
      "allOf": [
        {
          "contains": {
            "const": "ES256"
          }
        },
        {
          "contains": {
            "const": "RS256"
          }
        }
      ]
    },
    "agent_profile_versions_supported": {
      "type": "array",
      "contains": {
        "const": "0.1"
      }
    },
    "agent_key_endorsements": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$"
      }
    },
    "prompt_values_supported": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1
      }
    }
  }
}
```

## agent-card

A2A 1.0 Agent Card (required members and the inbox interface). Section [4.3](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/agent-card.schema.json) · [Example](https://xagentconnect.com/examples/wire/agent-card.json)

### Example

**agent-card.json**

``` json
{
  "name": "alan.provider.example",
  "description": "Agent inbox",
  "version": "1",
  "supportedInterfaces": [
    {
      "url": "https://provider.example/agents/alan/a2a",
      "protocolBinding": "JSONRPC",
      "protocolVersion": "1.0"
    }
  ],
  "capabilities": {
    "streaming": false,
    "pushNotifications": false
  },
  "securitySchemes": {
    "oauth": {
      "httpAuthSecurityScheme": {
        "scheme": "Bearer"
      }
    }
  },
  "securityRequirements": [
    {
      "schemes": {
        "oauth": {
          "list": []
        }
      }
    }
  ],
  "defaultInputModes": [
    "text/plain"
  ],
  "defaultOutputModes": [
    "text/plain"
  ],
  "skills": [
    {
      "id": "inbox",
      "name": "Inbox",
      "description": "Accepts messages for the owner",
      "tags": [
        "inbox"
      ]
    }
  ]
}
```

### Schema

**agent-card.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/agent-card.schema.json",
  "title": "A2A 1.0 Agent Card (required members and the inbox interface)",
  "$comment": "xAgentConnect v0.1, section 4.3. The specification text prevails.",
  "type": "object",
  "required": [
    "name",
    "description",
    "version",
    "supportedInterfaces",
    "capabilities",
    "defaultInputModes",
    "defaultOutputModes",
    "skills"
  ],
  "properties": {
    "name": {
      "type": "string",
      "minLength": 1
    },
    "description": {
      "type": "string",
      "minLength": 1
    },
    "version": {
      "type": "string",
      "minLength": 1
    },
    "capabilities": {
      "type": "object"
    },
    "defaultInputModes": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1
      }
    },
    "defaultOutputModes": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1
      }
    },
    "skills": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "id",
          "name",
          "description",
          "tags"
        ],
        "properties": {}
      },
      "minItems": 1
    },
    "supportedInterfaces": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "url",
          "protocolBinding",
          "protocolVersion"
        ],
        "properties": {}
      },
      "contains": {
        "type": "object",
        "required": [
          "url",
          "protocolBinding",
          "protocolVersion"
        ],
        "properties": {
          "url": {
            "type": "string",
            "pattern": "^https://"
          },
          "protocolBinding": {
            "const": "JSONRPC"
          },
          "protocolVersion": {
            "const": "1.0"
          }
        }
      }
    }
  }
}
```

## protected-resource-metadata

Inbox protected resource metadata (RFC 9728). Section [4.3](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/protected-resource-metadata.schema.json) · [Example](https://xagentconnect.com/examples/wire/protected-resource-metadata.json)

### Example

**protected-resource-metadata.json**

``` json
{
  "resource": "https://provider.example/agents/alan/a2a",
  "authorization_servers": [
    "https://provider.example"
  ]
}
```

### Schema

**protected-resource-metadata.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/protected-resource-metadata.schema.json",
  "title": "Inbox protected resource metadata (RFC 9728)",
  "$comment": "xAgentConnect v0.1, section 4.3. The specification text prevails.",
  "type": "object",
  "required": [
    "resource",
    "authorization_servers"
  ],
  "properties": {
    "resource": {
      "type": "string",
      "pattern": "^https://"
    },
    "authorization_servers": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^https://"
      },
      "minItems": 1
    }
  }
}
```

## client-metadata

Site client metadata document. Section [5](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/client-metadata.schema.json) · [Example](https://xagentconnect.com/examples/wire/client-metadata.json)

### Example

**client-metadata.json**

``` json
{
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "client_name": "Example Shop",
  "redirect_uris": [
    "https://shop.example/agent/callback"
  ],
  "grant_types": [
    "authorization_code",
    "refresh_token"
  ],
  "response_types": [
    "code"
  ],
  "token_endpoint_auth_methods_supported": [
    "private_key_jwt"
  ],
  "id_token_signed_response_alg": "ES256",
  "jwks_uri": "https://shop.example/agent/jwks.json",
  "agent_actions_mcp_url": "https://shop.example/mcp"
}
```

### Schema

**client-metadata.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/client-metadata.schema.json",
  "title": "Site client metadata document",
  "$comment": "xAgentConnect v0.1, section 5. That jwks_uri, every redirect_uri and agent_actions_mcp_url have the origin of client_id cannot be expressed here. The specification text prevails.",
  "type": "object",
  "required": [
    "client_id",
    "redirect_uris",
    "id_token_signed_response_alg",
    "token_endpoint_auth_methods_supported"
  ],
  "properties": {
    "client_id": {
      "type": "string",
      "pattern": "^https://[^/?#@]+/\\.well-known/agent-client/[^?#]+$"
    },
    "client_name": {
      "type": "string",
      "minLength": 1
    },
    "redirect_uris": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^https://"
      },
      "minItems": 1
    },
    "token_endpoint_auth_methods_supported": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "not": {
          "pattern": "^client_secret_"
        }
      },
      "contains": {
        "enum": [
          "private_key_jwt",
          "none"
        ]
      }
    },
    "id_token_signed_response_alg": {
      "const": "ES256"
    },
    "jwks_uri": {
      "type": "string",
      "pattern": "^https://"
    },
    "jwks": {
      "type": "object",
      "required": [
        "keys"
      ],
      "properties": {
        "keys": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "kty"
            ],
            "properties": {
              "kty": {
                "type": "string",
                "minLength": 1
              },
              "kid": {
                "type": "string",
                "minLength": 1
              }
            },
            "not": {
              "anyOf": [
                {
                  "required": [
                    "d"
                  ]
                },
                {
                  "required": [
                    "p"
                  ]
                },
                {
                  "required": [
                    "q"
                  ]
                },
                {
                  "required": [
                    "k"
                  ]
                }
              ]
            }
          },
          "contains": {
            "type": "object",
            "required": [
              "kty",
              "crv",
              "x",
              "y",
              "kid"
            ],
            "properties": {
              "kty": {
                "const": "EC"
              },
              "crv": {
                "const": "P-256"
              },
              "x": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_-]{43}$"
              },
              "y": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_-]{43}$"
              },
              "kid": {
                "type": "string",
                "minLength": 1
              },
              "use": {
                "const": "sig"
              },
              "alg": {
                "const": "ES256"
              }
            },
            "not": {
              "required": [
                "d"
              ]
            }
          }
        }
      }
    },
    "agent_actions_mcp_url": {
      "type": "string",
      "pattern": "^https://[^?#]+$"
    },
    "grant_types": {
      "type": "array",
      "contains": {
        "const": "authorization_code"
      }
    },
    "response_types": {
      "type": "array",
      "contains": {
        "const": "code"
      }
    }
  },
  "not": {
    "required": [
      "client_secret"
    ]
  },
  "allOf": [
    {
      "$comment": "private_key_jwt needs exactly one of jwks and jwks_uri",
      "anyOf": [
        {
          "not": {
            "properties": {
              "token_endpoint_auth_methods_supported": {
                "contains": {
                  "const": "private_key_jwt"
                }
              }
            }
          }
        },
        {
          "required": [
            "jwks_uri"
          ],
          "not": {
            "required": [
              "jwks"
            ]
          }
        },
        {
          "required": [
            "jwks"
          ],
          "not": {
            "required": [
              "jwks_uri"
            ]
          }
        }
      ]
    },
    {
      "$comment": "actions need private_key_jwt",
      "anyOf": [
        {
          "not": {
            "required": [
              "agent_actions_mcp_url"
            ]
          }
        },
        {
          "properties": {
            "token_endpoint_auth_methods_supported": {
              "contains": {
                "const": "private_key_jwt"
              }
            }
          }
        }
      ]
    }
  ]
}
```

## jwks

Public JWK Set (provider or site). Section [8.3](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/jwks.schema.json) · [Example](https://xagentconnect.com/examples/wire/jwks.json)

### Example

**jwks.json**

``` json
{
  "keys": [
    {
      "kty": "EC",
      "crv": "P-256",
      "kid": "2026-12",
      "use": "sig",
      "alg": "ES256",
      "x": "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU",
      "y": "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0"
    }
  ]
}
```

### Schema

**jwks.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/jwks.schema.json",
  "title": "Public JWK Set (provider or site)",
  "$comment": "xAgentConnect v0.1, section 8.3: at least one P-256 signing key with a kid. Other keys may be present and are ignored. The specification text prevails.",
  "type": "object",
  "required": [
    "keys"
  ],
  "properties": {
    "keys": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "kty"
        ],
        "properties": {
          "kty": {
            "type": "string",
            "minLength": 1
          },
          "kid": {
            "type": "string",
            "minLength": 1
          }
        },
        "not": {
          "anyOf": [
            {
              "required": [
                "d"
              ]
            },
            {
              "required": [
                "p"
              ]
            },
            {
              "required": [
                "q"
              ]
            },
            {
              "required": [
                "k"
              ]
            }
          ]
        }
      },
      "minItems": 1,
      "contains": {
        "type": "object",
        "required": [
          "kty",
          "crv",
          "x",
          "y",
          "kid"
        ],
        "properties": {
          "kty": {
            "const": "EC"
          },
          "crv": {
            "const": "P-256"
          },
          "x": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{43}$"
          },
          "y": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{43}$"
          },
          "kid": {
            "type": "string",
            "minLength": 1
          },
          "use": {
            "const": "sig"
          },
          "alg": {
            "const": "ES256"
          }
        },
        "not": {
          "required": [
            "d"
          ]
        }
      }
    }
  }
}
```

## authorization-request

Authorization request query parameters. Section [6.1](https://xagentconnect.com/developers/specification.md), [6.6](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/authorization-request.schema.json) · [Example](https://xagentconnect.com/examples/wire/authorization-request.json)

### Example

**authorization-request.json**

``` json
{
  "response_type": "code",
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "redirect_uri": "https://shop.example/agent/callback",
  "scope": "openid agent:inbox agent:act",
  "resource": "https://provider.example/agents/alan/a2a",
  "login_hint": "alan@provider.example",
  "state": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "nonce": "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
  "code_challenge": "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
  "code_challenge_method": "S256",
  "agent_profile_version": "0.1"
}
```

### Schema

**authorization-request.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/authorization-request.schema.json",
  "title": "Authorization request query parameters",
  "$comment": "xAgentConnect v0.1, sections 2.1, 6.1 and 6.6 (prompt=create). The specification text prevails.",
  "type": "object",
  "required": [
    "response_type",
    "client_id",
    "redirect_uri",
    "scope",
    "state",
    "nonce",
    "code_challenge",
    "code_challenge_method",
    "agent_profile_version"
  ],
  "properties": {
    "response_type": {
      "const": "code"
    },
    "client_id": {
      "type": "string",
      "pattern": "^https://[^/?#@]+/\\.well-known/agent-client/[^?#]+$"
    },
    "redirect_uri": {
      "type": "string",
      "pattern": "^https://"
    },
    "scope": {
      "type": "string",
      "pattern": "^(?=(.* )?openid( |$))(?=(.* )?agent:inbox( |$))(openid|agent:inbox|agent:act)( (openid|agent:inbox|agent:act))*$"
    },
    "resource": {
      "type": "string",
      "pattern": "^https://"
    },
    "login_hint": {
      "type": "string",
      "pattern": "^([a-z0-9._-]{1,64}@)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$",
      "maxLength": 318
    },
    "state": {
      "type": "string",
      "minLength": 1
    },
    "nonce": {
      "type": "string",
      "minLength": 1
    },
    "code_challenge": {
      "type": "string",
      "minLength": 43,
      "maxLength": 43
    },
    "code_challenge_method": {
      "const": "S256"
    },
    "prompt": {
      "type": "string",
      "minLength": 1
    },
    "agent_profile_version": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"
    }
  },
  "anyOf": [
    {
      "required": [
        "resource",
        "login_hint"
      ],
      "not": {
        "properties": {
          "prompt": {
            "pattern": "(^| )create( |$)"
          }
        },
        "required": [
          "prompt"
        ]
      }
    },
    {
      "properties": {
        "prompt": {
          "const": "create"
        }
      },
      "required": [
        "prompt"
      ],
      "not": {
        "required": [
          "resource"
        ]
      }
    }
  ]
}
```

## authorization-response

Authorization response parameters (success). Section [6.1](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/authorization-response.schema.json) · [Example](https://xagentconnect.com/examples/wire/authorization-response.json)

### Example

**authorization-response.json**

``` json
{
  "code": "SplxlOBeZQQYbYS6WxSbIA",
  "state": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "iss": "https://provider.example"
}
```

### Schema

**authorization-response.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/authorization-response.schema.json",
  "title": "Authorization response parameters (success)",
  "$comment": "xAgentConnect v0.1, section 6.1. The specification text prevails.",
  "type": "object",
  "required": [
    "code",
    "state",
    "iss"
  ],
  "properties": {
    "code": {
      "type": "string",
      "minLength": 1
    },
    "state": {
      "type": "string",
      "minLength": 1
    },
    "iss": {
      "type": "string",
      "pattern": "^https://"
    }
  }
}
```

## token-request

Token request form parameters. Section [6.1](https://xagentconnect.com/developers/specification.md), [6.6](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/token-request.schema.json) · [Example](https://xagentconnect.com/examples/wire/token-request.json)

### Example

**token-request.json**

``` json
{
  "grant_type": "authorization_code",
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "code": "SplxlOBeZQQYbYS6WxSbIA",
  "redirect_uri": "https://shop.example/agent/callback",
  "code_verifier": "DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD",
  "resource": "https://provider.example/agents/alan/a2a",
  "client_assertion_type": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
  "client_assertion": "eyJ.eyJ.sig"
}
```

### Schema

**token-request.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/token-request.schema.json",
  "title": "Token request form parameters",
  "$comment": "xAgentConnect v0.1, sections 6.1, 6.4 and 6.6. Only a code exchange after prompt=create omits resource, which this schema cannot check. The method (client assertion or none) is fixed per grant, which this schema cannot express. The specification text prevails.",
  "type": "object",
  "required": [
    "grant_type",
    "client_id"
  ],
  "properties": {
    "grant_type": {
      "enum": [
        "authorization_code",
        "refresh_token"
      ]
    },
    "client_id": {
      "type": "string",
      "pattern": "^https://[^/?#@]+/\\.well-known/agent-client/[^?#]+$"
    },
    "resource": {
      "type": "string",
      "pattern": "^https://"
    },
    "client_assertion_type": {
      "const": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"
    },
    "client_assertion": {
      "type": "string",
      "minLength": 1
    }
  },
  "anyOf": [
    {
      "properties": {
        "grant_type": {
          "const": "authorization_code"
        }
      },
      "required": [
        "code",
        "redirect_uri",
        "code_verifier"
      ]
    },
    {
      "properties": {
        "grant_type": {
          "const": "refresh_token"
        }
      },
      "required": [
        "refresh_token",
        "resource"
      ]
    }
  ],
  "allOf": [
    {
      "anyOf": [
        {
          "required": [
            "client_assertion",
            "client_assertion_type"
          ]
        },
        {
          "not": {
            "anyOf": [
              {
                "required": [
                  "client_assertion"
                ]
              },
              {
                "required": [
                  "client_assertion_type"
                ]
              }
            ]
          }
        }
      ]
    }
  ]
}
```

## client-assertion

Client assertion JWT, decoded. Section [6.1](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/client-assertion.schema.json) · [Example](https://xagentconnect.com/examples/wire/client-assertion.json)

### Example

**client-assertion.json**

``` json
{
  "header": {
    "alg": "ES256",
    "typ": "client-authentication+jwt",
    "kid": "site-1"
  },
  "claims": {
    "iss": "https://shop.example/.well-known/agent-client/client.json",
    "sub": "https://shop.example/.well-known/agent-client/client.json",
    "aud": "https://provider.example",
    "jti": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
    "iat": 1782000000,
    "exp": 1782000060
  }
}
```

### Schema

**client-assertion.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/client-assertion.schema.json",
  "title": "Client assertion JWT, decoded",
  "$comment": "xAgentConnect v0.1, section 6.1. That exp is at most 60 s after iat, and that both are current within 30 s, cannot be expressed here. The specification text prevails.",
  "type": "object",
  "required": [
    "header",
    "claims"
  ],
  "properties": {
    "header": {
      "type": "object",
      "required": [
        "alg",
        "kid"
      ],
      "properties": {
        "alg": {
          "const": "ES256"
        },
        "typ": {
          "const": "client-authentication+jwt"
        },
        "kid": {
          "type": "string",
          "minLength": 1
        }
      }
    },
    "claims": {
      "type": "object",
      "required": [
        "iss",
        "sub",
        "aud",
        "jti",
        "exp",
        "iat"
      ],
      "properties": {
        "iss": {
          "type": "string",
          "pattern": "^https://[^/?#@]+/\\.well-known/agent-client/[^?#]+$"
        },
        "sub": {
          "type": "string",
          "pattern": "^https://[^/?#@]+/\\.well-known/agent-client/[^?#]+$"
        },
        "aud": {
          "type": "string",
          "pattern": "^https://"
        },
        "jti": {
          "type": "string",
          "minLength": 1
        },
        "iat": {
          "type": "integer",
          "minimum": 0
        },
        "exp": {
          "type": "integer",
          "minimum": 0
        }
      }
    }
  }
}
```

## token-response

Token response. Section [6.4](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/token-response.schema.json) · [Example](https://xagentconnect.com/examples/wire/token-response.json)

### Example

**token-response.json**

``` json
{
  "access_token": "SlAV32hkKG",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "8xLOxBtZp8",
  "id_token": "eyJ.eyJ.sig",
  "scope": "openid agent:inbox agent:act"
}
```

### Schema

**token-response.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/token-response.schema.json",
  "title": "Token response",
  "$comment": "xAgentConnect v0.1, section 6.4. The answer to a code exchange must contain id_token and refresh_token, and the answer to a refresh may omit both (a public client always gets a new refresh_token, unless its tokens are sender-constrained), which this schema cannot check. The specification text prevails.",
  "type": "object",
  "required": [
    "access_token",
    "token_type",
    "scope"
  ],
  "properties": {
    "access_token": {
      "type": "string",
      "minLength": 1
    },
    "token_type": {
      "type": "string",
      "pattern": "^[Bb]earer$"
    },
    "expires_in": {
      "type": "integer",
      "minimum": 0
    },
    "refresh_token": {
      "type": "string",
      "minLength": 1
    },
    "id_token": {
      "type": "string",
      "minLength": 1
    },
    "scope": {
      "type": "string",
      "pattern": "^(?=(.* )?openid( |$))(?=(.* )?agent:inbox( |$))(openid|agent:inbox|agent:act)( (openid|agent:inbox|agent:act))*$"
    }
  }
}
```

## id-token

ID token, decoded. Section [6.4](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/id-token.schema.json) · [Example](https://xagentconnect.com/examples/wire/id-token.json)

### Example

**id-token.json**

``` json
{
  "header": {
    "alg": "ES256",
    "kid": "2026-12"
  },
  "claims": {
    "iss": "https://provider.example",
    "sub": "f4a1c9d0b7e24a6f",
    "aud": "https://shop.example/.well-known/agent-client/client.json",
    "exp": 1782000600,
    "iat": 1782000000,
    "nonce": "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
    "agent_handle": "alan@provider.example"
  }
}
```

### Schema

**id-token.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/id-token.schema.json",
  "title": "ID token, decoded",
  "$comment": "xAgentConnect v0.1, section 6.4. The ID token of a code exchange must contain the nonce of the request and one from a refresh may omit it, which this schema cannot check. The specification text prevails.",
  "type": "object",
  "required": [
    "header",
    "claims"
  ],
  "properties": {
    "header": {
      "type": "object",
      "required": [
        "alg"
      ],
      "properties": {
        "alg": {
          "const": "ES256"
        }
      }
    },
    "claims": {
      "type": "object",
      "required": [
        "iss",
        "sub",
        "aud",
        "exp",
        "iat",
        "agent_handle"
      ],
      "properties": {
        "iss": {
          "type": "string",
          "pattern": "^https://"
        },
        "sub": {
          "type": "string",
          "minLength": 1
        },
        "aud": {
          "type": [
            "string",
            "array"
          ]
        },
        "exp": {
          "type": "integer",
          "minimum": 0
        },
        "iat": {
          "type": "integer",
          "minimum": 0
        },
        "nonce": {
          "type": "string",
          "minLength": 1
        },
        "agent_handle": {
          "type": "string",
          "pattern": "^([a-z0-9._-]{1,64}@)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$",
          "maxLength": 318
        }
      }
    }
  }
}
```

## revocation-request

Revocation request form parameters (RFC 7009). Section [6.5](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/revocation-request.schema.json) · [Example](https://xagentconnect.com/examples/wire/revocation-request.json)

### Example

**revocation-request.json**

``` json
{
  "token": "8xLOxBtZp8",
  "token_type_hint": "refresh_token",
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "client_assertion_type": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
  "client_assertion": "eyJ.eyJ.sig"
}
```

### Schema

**revocation-request.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/revocation-request.schema.json",
  "title": "Revocation request form parameters (RFC 7009)",
  "$comment": "xAgentConnect v0.1, section 6.5. The specification text prevails.",
  "type": "object",
  "required": [
    "token",
    "client_id"
  ],
  "properties": {
    "token": {
      "type": "string",
      "minLength": 1
    },
    "token_type_hint": {
      "enum": [
        "refresh_token",
        "access_token"
      ]
    },
    "client_id": {
      "type": "string",
      "pattern": "^https://[^/?#@]+/\\.well-known/agent-client/[^?#]+$"
    },
    "client_assertion_type": {
      "const": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"
    },
    "client_assertion": {
      "type": "string",
      "minLength": 1
    }
  },
  "allOf": [
    {
      "anyOf": [
        {
          "required": [
            "client_assertion",
            "client_assertion_type"
          ]
        },
        {
          "not": {
            "anyOf": [
              {
                "required": [
                  "client_assertion"
                ]
              },
              {
                "required": [
                  "client_assertion_type"
                ]
              }
            ]
          }
        }
      ]
    }
  ]
}
```

## send-message-request

A2A SendMessage request. Section [7.1](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/send-message-request.schema.json) · [Example](https://xagentconnect.com/examples/wire/send-message-request.json)

### Example

**send-message-request.json**

``` json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "SendMessage",
  "params": {
    "message": {
      "messageId": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
      "role": "ROLE_USER",
      "parts": [
        {
          "text": "Your order has shipped."
        }
      ]
    },
    "configuration": {
      "returnImmediately": true
    }
  }
}
```

### Schema

**send-message-request.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/send-message-request.schema.json",
  "title": "A2A SendMessage request",
  "$comment": "xAgentConnect v0.1, section 7.1. The specification text prevails.",
  "type": "object",
  "required": [
    "jsonrpc",
    "id",
    "method",
    "params"
  ],
  "properties": {
    "jsonrpc": {
      "const": "2.0"
    },
    "id": {
      "type": [
        "string",
        "integer"
      ]
    },
    "method": {
      "const": "SendMessage"
    },
    "params": {
      "type": "object",
      "required": [
        "message",
        "configuration"
      ],
      "properties": {
        "tenant": {
          "type": "string",
          "minLength": 1
        },
        "message": {
          "type": "object",
          "required": [
            "messageId",
            "role",
            "parts"
          ],
          "properties": {
            "messageId": {
              "type": "string",
              "minLength": 1
            },
            "role": {
              "const": "ROLE_USER"
            },
            "parts": {
              "type": "array",
              "items": {
                "type": "object",
                "anyOf": [
                  {
                    "required": [
                      "text"
                    ]
                  },
                  {
                    "required": [
                      "data"
                    ]
                  }
                ],
                "properties": {
                  "text": {
                    "type": "string"
                  }
                }
              },
              "minItems": 1
            }
          },
          "not": {
            "required": [
              "taskId"
            ]
          }
        },
        "configuration": {
          "type": "object",
          "required": [
            "returnImmediately"
          ],
          "properties": {
            "returnImmediately": {
              "const": true
            }
          }
        }
      }
    }
  }
}
```

## send-message-response

A2A SendMessage response. Section [7.1](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/send-message-response.schema.json) · [Example](https://xagentconnect.com/examples/wire/send-message-response.json)

### Example

**send-message-response.json**

``` json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "task": {
      "id": "task-123",
      "status": {
        "state": "TASK_STATE_WORKING"
      },
      "metadata": {
        "agent_reply_until": "2027-01-05T00:00:00Z"
      }
    }
  }
}
```

### Schema

**send-message-response.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/send-message-response.schema.json",
  "title": "A2A SendMessage response",
  "$comment": "xAgentConnect v0.1, section 7.1. The specification text prevails.",
  "type": "object",
  "required": [
    "jsonrpc",
    "id",
    "result"
  ],
  "properties": {
    "jsonrpc": {
      "const": "2.0"
    },
    "id": {
      "type": [
        "string",
        "integer"
      ]
    },
    "result": {
      "type": "object",
      "required": [
        "task"
      ],
      "properties": {
        "task": {
          "type": "object",
          "required": [
            "id",
            "status",
            "metadata"
          ],
          "properties": {
            "id": {
              "type": "string",
              "minLength": 1
            },
            "status": {
              "type": "object",
              "required": [
                "state"
              ],
              "properties": {
                "state": {
                  "enum": [
                    "TASK_STATE_WORKING",
                    "TASK_STATE_COMPLETED"
                  ]
                }
              }
            },
            "metadata": {
              "type": "object",
              "required": [
                "agent_reply_until"
              ],
              "properties": {
                "agent_reply_until": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(\\.\\d+)?(Z|[+-]\\d\\d:\\d\\d)$"
                }
              }
            },
            "artifacts": {
              "type": "array",
              "items": {
                "type": "object",
                "required": [
                  "artifactId",
                  "parts"
                ],
                "properties": {
                  "artifactId": {
                    "type": "string",
                    "minLength": 1
                  },
                  "parts": {
                    "type": "array",
                    "items": {
                      "type": "object",
                      "required": [
                        "text"
                      ],
                      "properties": {
                        "text": {
                          "type": "string"
                        }
                      }
                    },
                    "minItems": 1
                  },
                  "metadata": {
                    "type": "object",
                    "required": [],
                    "properties": {
                      "agent_ai_generated": {
                        "type": "boolean"
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
```

## get-task-request

A2A GetTask request. Section [7.2](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/get-task-request.schema.json) · [Example](https://xagentconnect.com/examples/wire/get-task-request.json)

### Example

**get-task-request.json**

``` json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "GetTask",
  "params": {
    "id": "task-123"
  }
}
```

### Schema

**get-task-request.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/get-task-request.schema.json",
  "title": "A2A GetTask request",
  "$comment": "xAgentConnect v0.1, section 7.2. The specification text prevails.",
  "type": "object",
  "required": [
    "jsonrpc",
    "id",
    "method",
    "params"
  ],
  "properties": {
    "jsonrpc": {
      "const": "2.0"
    },
    "id": {
      "type": [
        "string",
        "integer"
      ]
    },
    "method": {
      "const": "GetTask"
    },
    "params": {
      "type": "object",
      "required": [
        "id"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "tenant": {
          "type": "string",
          "minLength": 1
        }
      }
    }
  }
}
```

## get-task-response

A2A GetTask response with an owner-approved reply. Section [7.2](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/get-task-response.schema.json) · [Example](https://xagentconnect.com/examples/wire/get-task-response.json)

### Example

**get-task-response.json**

``` json
{
  "jsonrpc": "2.0",
  "id": 2,
  "result": {
    "id": "task-123",
    "status": {
      "state": "TASK_STATE_WORKING"
    },
    "metadata": {
      "agent_reply_until": "2027-01-05T00:00:00Z"
    },
    "artifacts": [
      {
        "artifactId": "reply-1",
        "parts": [
          {
            "text": "Thanks, received."
          }
        ],
        "metadata": {
          "agent_ai_generated": true
        }
      }
    ]
  }
}
```

### Schema

**get-task-response.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/get-task-response.schema.json",
  "title": "A2A GetTask response with an owner-approved reply",
  "$comment": "xAgentConnect v0.1, section 7.2. The specification text prevails.",
  "type": "object",
  "required": [
    "jsonrpc",
    "id",
    "result"
  ],
  "properties": {
    "jsonrpc": {
      "const": "2.0"
    },
    "id": {
      "type": [
        "string",
        "integer"
      ]
    },
    "result": {
      "type": "object",
      "required": [
        "id",
        "status",
        "metadata"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "status": {
          "type": "object",
          "required": [
            "state"
          ],
          "properties": {
            "state": {
              "enum": [
                "TASK_STATE_WORKING",
                "TASK_STATE_COMPLETED"
              ]
            }
          }
        },
        "metadata": {
          "type": "object",
          "required": [
            "agent_reply_until"
          ],
          "properties": {
            "agent_reply_until": {
              "type": "string",
              "pattern": "^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(\\.\\d+)?(Z|[+-]\\d\\d:\\d\\d)$"
            }
          }
        },
        "artifacts": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "artifactId",
              "parts"
            ],
            "properties": {
              "artifactId": {
                "type": "string",
                "minLength": 1
              },
              "parts": {
                "type": "array",
                "items": {
                  "type": "object",
                  "required": [
                    "text"
                  ],
                  "properties": {
                    "text": {
                      "type": "string"
                    }
                  }
                },
                "minItems": 1
              },
              "metadata": {
                "type": "object",
                "required": [],
                "properties": {
                  "agent_ai_generated": {
                    "type": "boolean"
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
```

## tools-list-request

MCP tools/list request body. Section [8.1](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/tools-list-request.schema.json) · [Example](https://xagentconnect.com/examples/wire/tools-list-request.json)

### Example

**tools-list-request.json**

``` json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/list",
  "params": {
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": {
        "name": "ExampleProvider",
        "version": "1.0"
      },
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
```

### Schema

**tools-list-request.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/tools-list-request.schema.json",
  "title": "MCP tools/list request body",
  "$comment": "xAgentConnect v0.1, section 8.1. The specification text prevails.",
  "type": "object",
  "required": [
    "jsonrpc",
    "id",
    "method",
    "params"
  ],
  "properties": {
    "jsonrpc": {
      "const": "2.0"
    },
    "id": {
      "type": [
        "string",
        "integer"
      ]
    },
    "method": {
      "const": "tools/list"
    },
    "params": {
      "type": "object",
      "required": [
        "_meta"
      ],
      "properties": {
        "_meta": {
          "type": "object",
          "required": [
            "io.modelcontextprotocol/protocolVersion",
            "io.modelcontextprotocol/clientCapabilities"
          ],
          "properties": {
            "io.modelcontextprotocol/protocolVersion": {
              "const": "2026-07-28"
            },
            "io.modelcontextprotocol/clientCapabilities": {
              "type": "object",
              "not": {
                "anyOf": [
                  {
                    "required": [
                      "sampling"
                    ]
                  },
                  {
                    "required": [
                      "elicitation"
                    ]
                  },
                  {
                    "required": [
                      "roots"
                    ]
                  }
                ]
              }
            }
          }
        },
        "cursor": {
          "type": "string"
        }
      }
    }
  }
}
```

## tools-list-response

MCP tools/list response. Section [8.1](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/tools-list-response.schema.json) · [Example](https://xagentconnect.com/examples/wire/tools-list-response.json)

### Example

**tools-list-response.json**

``` json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "resultType": "complete",
    "ttlMs": 0,
    "cacheScope": "private",
    "tools": [
      {
        "name": "cancel_order",
        "description": "Cancels an order that has not shipped. This cannot be undone.",
        "inputSchema": {
          "type": "object",
          "properties": {
            "order_id": {
              "type": "string"
            }
          },
          "required": [
            "order_id"
          ],
          "additionalProperties": false
        }
      }
    ]
  }
}
```

### Schema

**tools-list-response.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/tools-list-response.schema.json",
  "title": "MCP tools/list response",
  "$comment": "xAgentConnect v0.1, section 8.1. The nesting, $ref cycle and size limits on inputSchema cannot be expressed here. The specification text prevails.",
  "type": "object",
  "required": [
    "jsonrpc",
    "id",
    "result"
  ],
  "properties": {
    "jsonrpc": {
      "const": "2.0"
    },
    "id": {
      "type": [
        "string",
        "integer"
      ]
    },
    "result": {
      "type": "object",
      "required": [
        "resultType",
        "tools",
        "ttlMs",
        "cacheScope"
      ],
      "properties": {
        "resultType": {
          "const": "complete"
        },
        "tools": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "name",
              "inputSchema"
            ],
            "properties": {
              "name": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.-]{1,64}$"
              },
              "description": {
                "type": "string"
              },
              "inputSchema": {
                "type": "object"
              }
            }
          },
          "maxItems": 50
        },
        "ttlMs": {
          "type": "integer",
          "minimum": 0
        },
        "cacheScope": {
          "enum": [
            "public",
            "private"
          ]
        },
        "nextCursor": {
          "type": "string"
        }
      }
    }
  }
}
```

## tools-call-request

MCP tools/call request body. Section [8.1](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/tools-call-request.schema.json) · [Example](https://xagentconnect.com/examples/wire/tools-call-request.json) · [Exact bytes](https://xagentconnect.com/examples/wire/tools-call-request.body)

### Example

**tools-call-request.json**

``` json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "cancel_order",
    "arguments": {
      "order_id": "A-100"
    },
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": {
        "name": "ExampleProvider",
        "version": "1.0"
      },
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
```

### Exact bytes

**tools-call-request.body**

``` json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"cancel_order","arguments":{"order_id":"A-100"},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"ExampleProvider","version":"1.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}
```

### Schema

**tools-call-request.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/tools-call-request.schema.json",
  "title": "MCP tools/call request body",
  "$comment": "xAgentConnect v0.1, section 8.1. The specification text prevails.",
  "type": "object",
  "required": [
    "jsonrpc",
    "id",
    "method",
    "params"
  ],
  "properties": {
    "jsonrpc": {
      "const": "2.0"
    },
    "id": {
      "type": [
        "string",
        "integer"
      ]
    },
    "method": {
      "const": "tools/call"
    },
    "params": {
      "type": "object",
      "required": [
        "name",
        "arguments",
        "_meta"
      ],
      "properties": {
        "name": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.-]{1,64}$"
        },
        "arguments": {
          "type": "object"
        },
        "_meta": {
          "type": "object",
          "required": [
            "io.modelcontextprotocol/protocolVersion",
            "io.modelcontextprotocol/clientCapabilities"
          ],
          "properties": {
            "io.modelcontextprotocol/protocolVersion": {
              "const": "2026-07-28"
            },
            "io.modelcontextprotocol/clientCapabilities": {
              "type": "object",
              "not": {
                "anyOf": [
                  {
                    "required": [
                      "sampling"
                    ]
                  },
                  {
                    "required": [
                      "elicitation"
                    ]
                  },
                  {
                    "required": [
                      "roots"
                    ]
                  }
                ]
              }
            }
          }
        }
      }
    }
  }
}
```

## tools-call-response

MCP tools/call response. Section [8.4](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/tools-call-response.schema.json) · [Example](https://xagentconnect.com/examples/wire/tools-call-response.json)

### Example

**tools-call-response.json**

``` json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "resultType": "complete",
    "content": [
      {
        "type": "text",
        "text": "Order A-100 cancelled."
      }
    ]
  }
}
```

### Schema

**tools-call-response.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/tools-call-response.schema.json",
  "title": "MCP tools/call response",
  "$comment": "xAgentConnect v0.1, section 8.4. The specification text prevails.",
  "type": "object",
  "required": [
    "jsonrpc",
    "id",
    "result"
  ],
  "properties": {
    "jsonrpc": {
      "const": "2.0"
    },
    "id": {
      "type": [
        "string",
        "integer"
      ]
    },
    "result": {
      "type": "object",
      "required": [
        "resultType",
        "content"
      ],
      "properties": {
        "resultType": {
          "const": "complete"
        },
        "content": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "isError": {
          "type": "boolean"
        }
      }
    }
  }
}
```

## call-error

MCP error response to a call. Section [8.5](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/call-error.schema.json) · [Example](https://xagentconnect.com/examples/wire/call-error.json)

### Example

**call-error.json**

``` json
{
  "jsonrpc": "2.0",
  "id": 1,
  "error": {
    "code": 40901,
    "message": "This approval_id was used for another call",
    "data": {
      "reason": "approval_conflict"
    }
  }
}
```

### Schema

**call-error.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/call-error.schema.json",
  "title": "MCP error response to a call",
  "$comment": "xAgentConnect v0.1, section 8.5. The two reasons are sent with HTTP status 409; other errors are those of MCP. The specification text prevails.",
  "type": "object",
  "required": [
    "jsonrpc",
    "error"
  ],
  "properties": {
    "jsonrpc": {
      "const": "2.0"
    },
    "id": {
      "type": [
        "string",
        "integer"
      ]
    },
    "error": {
      "type": "object",
      "required": [
        "code",
        "message"
      ],
      "properties": {
        "code": {
          "type": "integer"
        },
        "message": {
          "type": "string"
        },
        "data": {}
      },
      "anyOf": [
        {
          "properties": {
            "code": {
              "const": 40901
            },
            "data": {
              "type": "object",
              "required": [
                "reason"
              ],
              "properties": {
                "reason": {
                  "const": "approval_conflict"
                }
              }
            }
          },
          "required": [
            "data"
          ]
        },
        {
          "properties": {
            "code": {
              "const": 40902
            },
            "data": {
              "type": "object",
              "required": [
                "reason"
              ],
              "properties": {
                "reason": {
                  "const": "approval_in_progress"
                }
              }
            }
          },
          "required": [
            "data"
          ]
        },
        {
          "not": {
            "properties": {
              "code": {
                "enum": [
                  40901,
                  40902
                ]
              }
            }
          }
        }
      ]
    }
  }
}
```

## call-token

Call token JWT, decoded. Section [8.3](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/call-token.schema.json) · [Example](https://xagentconnect.com/examples/wire/call-token.json)

### Example

**call-token.json**

``` json
{
  "header": {
    "typ": "agent-call+jwt",
    "alg": "ES256",
    "kid": "2026-12"
  },
  "claims": {
    "iss": "https://provider.example",
    "aud": "https://shop.example/.well-known/agent-client/client.json",
    "sub": "f4a1c9d0b7e24a6f",
    "iat": 1782000000,
    "exp": 1782000060,
    "jti": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
    "htm": "POST",
    "htu": "https://shop.example/mcp",
    "body_sha256": "2lF0XowB49aDuAsBk66sa0Dve31OlHxf1OE126DjODs",
    "approval_id": "appr-7f3k"
  }
}
```

### Schema

**call-token.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/call-token.schema.json",
  "title": "Call token JWT, decoded",
  "$comment": "xAgentConnect v0.1, section 8.3. That exp is at most 60 s after iat, and approval_id is present only on tools/call, cannot be expressed here. The specification text prevails.",
  "type": "object",
  "required": [
    "header",
    "claims"
  ],
  "properties": {
    "header": {
      "type": "object",
      "required": [
        "typ",
        "alg",
        "kid"
      ],
      "properties": {
        "typ": {
          "const": "agent-call+jwt"
        },
        "alg": {
          "const": "ES256"
        },
        "kid": {
          "type": "string",
          "minLength": 1
        }
      }
    },
    "claims": {
      "type": "object",
      "required": [
        "iss",
        "aud",
        "sub",
        "iat",
        "exp",
        "jti",
        "htm",
        "htu",
        "body_sha256"
      ],
      "properties": {
        "iss": {
          "type": "string",
          "pattern": "^https://"
        },
        "aud": {
          "type": "string",
          "pattern": "^https://[^/?#@]+/\\.well-known/agent-client/[^?#]+$"
        },
        "sub": {
          "type": "string",
          "minLength": 1
        },
        "iat": {
          "type": "integer",
          "minimum": 0
        },
        "exp": {
          "type": "integer",
          "minimum": 0
        },
        "jti": {
          "type": "string",
          "minLength": 1
        },
        "htm": {
          "const": "POST"
        },
        "htu": {
          "type": "string",
          "pattern": "^https://[^?#]+$"
        },
        "body_sha256": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_-]{43}$"
        },
        "approval_id": {
          "type": "string",
          "minLength": 1
        }
      }
    }
  }
}
```

## key-endorsement

Key endorsement JWS, decoded. Section [8.3](https://xagentconnect.com/developers/specification.md). [Schema](https://xagentconnect.com/schemas/key-endorsement.schema.json) · [Example](https://xagentconnect.com/examples/wire/key-endorsement.json)

### Example

**key-endorsement.json**

``` json
{
  "header": {
    "typ": "agent-key+jwt",
    "alg": "ES256",
    "kid": "2026-06"
  },
  "payload": {
    "iss": "https://provider.example",
    "iat": 1782000000,
    "jwk": {
      "kty": "EC",
      "crv": "P-256",
      "kid": "2026-12",
      "use": "sig",
      "alg": "ES256",
      "x": "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU",
      "y": "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0"
    }
  }
}
```

### Schema

**key-endorsement.schema.json**

``` json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://xagentconnect.com/schemas/0.1/key-endorsement.schema.json",
  "title": "Key endorsement JWS, decoded",
  "$comment": "xAgentConnect v0.1, section 8.3. The specification text prevails.",
  "type": "object",
  "required": [
    "header",
    "payload"
  ],
  "properties": {
    "header": {
      "type": "object",
      "required": [
        "typ",
        "alg",
        "kid"
      ],
      "properties": {
        "typ": {
          "const": "agent-key+jwt"
        },
        "alg": {
          "const": "ES256"
        },
        "kid": {
          "type": "string",
          "minLength": 1
        }
      }
    },
    "payload": {
      "type": "object",
      "required": [
        "iss",
        "iat",
        "jwk"
      ],
      "properties": {
        "iss": {
          "type": "string",
          "pattern": "^https://"
        },
        "iat": {
          "type": "integer",
          "minimum": 0
        },
        "jwk": {
          "type": "object",
          "required": [
            "kty",
            "crv",
            "x",
            "y",
            "kid"
          ],
          "properties": {
            "kty": {
              "const": "EC"
            },
            "crv": {
              "const": "P-256"
            },
            "x": {
              "type": "string",
              "pattern": "^[A-Za-z0-9_-]{43}$"
            },
            "y": {
              "type": "string",
              "pattern": "^[A-Za-z0-9_-]{43}$"
            },
            "kid": {
              "type": "string",
              "minLength": 1
            },
            "use": {
              "const": "sig"
            },
            "alg": {
              "const": "ES256"
            }
          },
          "not": {
            "required": [
              "d"
            ]
          }
        }
      }
    }
  }
}
```
